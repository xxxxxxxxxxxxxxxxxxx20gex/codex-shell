import { expect, it } from "vitest";
import { actionKeys, poolsFor } from "./petRules";
import { columns, prepareSprite, rows, spritePack, spritePrompt } from "./sprite";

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
