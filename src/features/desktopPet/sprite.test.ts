import { expect, it } from "vitest";
import { actionKeys, poolsFor } from "./petRules";
import { columns, prepareSprite, rows, spritePack, spritePrompt } from "./sprite";
import { frameClock, pngTiming, withTiming } from "./spriteTiming";

it("retains relative holds when scaled, starting mid-clip or missing a timer", () => {
  const clock = frameClock({ delays: [40, 180, 80], duration: 600 }, 1);
  expect(clock(0)).toEqual({ frame: 1, remaining: 360 });
  expect(clock(359).frame).toBe(1);
  expect(clock(360)).toEqual({ frame: 2, remaining: 160 });
  expect(clock(600 * 10 + 555)).toEqual({ frame: 0, remaining: 45 });
  expect(clock(12000)).toEqual(clock(0));
});

it("round-trips original delays and user durations without stacking metadata; rejects corrupt or oversized tracks", async () => {
  const header = new Uint8Array(33);
  new DataView(header.buffer).setUint32(8, 13);
  const bare = new Blob([header]);
  const tracks = rows.map((_, i) => ({ delays: [20, 50, 100 + i], duration: 400 + i }));
  const file = withTiming(bare, tracks);
  const bytes = await file.arrayBuffer();
  const decoded = pngTiming(new DataView(bytes), 6, file);
  expect(decoded.tracks).toEqual(tracks);
  expect(decoded.png.size).toBe(bare.size);
  new Uint8Array(bytes)[42] ^= 1;
  expect(() => pngTiming(new DataView(bytes), 6, file)).toThrow("损坏");
  for (const delays of [[0, 50], [-5, 20], [1, 60000], Array(241).fill(40)]) {
    const bad = withTiming(bare, [{ delays, duration: 100 }, ...tracks.slice(1)]);
    const view = new DataView(await bad.arrayBuffer());
    expect(() => pngTiming(view, 6, bad)).toThrow("无效");
  }
});

it("binds every event to one valid row, with no unrelated GIF or random idle substitutions", () => {
  const { pools, idle, initial } = poolsFor(spritePack.clips, spritePack.rules);
  expect(initial.row).toBe(0);
  expect(idle).toEqual([]);
  for (const key of actionKeys) expect(pools[key]).toHaveLength(1);
  expect(new Set(Object.values(pools).flat().map(c=>c.row)).size).toBe(rows.length);
  expect(pools.turnFailed[0].label).toBe("失落");
  expect(pools.turnCompleted[0].label).toBe("完成");
  expect(pools.typing).toEqual(pools.waitingOnUserInput);
  expect(columns).toBe(8);
  expect(rows.map(row => row.duration)).toEqual([1920, 640, 1520, 720, 1200, 960]);
  for (const { poses } of rows) {
    expect(poses).toHaveLength(columns);
    expect(new Set(poses.map(pose => pose.join(","))).size).toBe(columns);
  }
});

it("describes the same frame order the player uses, and keeps the portrait request separate", () => {
  const prompt = spritePrompt("橘色围巾", true);
  expect(prompt).toContain("橘色围巾");
  expect(prompt).toContain("2048×1536");
  expect(prompt).toContain("8 列 6 行");
  rows.forEach((row, i) => expect(prompt).toContain(`${i+1}. ${row.cue}`));
  expect(spritePrompt("橘色围巾", false)).not.toContain(rows[1].cue);
});

it("rejects oversized, malformed, wrong-grid and animated PNGs before allocating a canvas", async () => {
  const header = new Uint8Array(45);
  const view = new DataView(header.buffer);
  await expect(prepareSprite(new Blob([header]), "portrait")).rejects.toThrow("PNG");
  header.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
  view.setUint32(16, 4096); view.setUint32(20, 1024);
  await expect(prepareSprite(new Blob([header]), "portrait")).rejects.toThrow("2048");
  await expect(prepareSprite(new Blob([header]), "sheet")).rejects.toThrow("2048×1536");
  view.setUint32(16, 1024);
  header.set([97,99,84,76],37);
  await expect(prepareSprite(new Blob([header]), "portrait")).rejects.toThrow("APNG");
});
