import { expect, it } from "vitest";
import { actionKeys, poolsFor } from "./petRules";
import { columns, companionPack, prepareSprite, rows, sleepPack, sleepRow, spritePack, whitePack } from "./sprite";
import { spriteGuide } from "./spriteGuide";
import { dog as extra, whiteClips as extraClips, linkedPreview, pages } from "./dogAtlas";
import { role, roleCount } from "./companion";
import { playbackClock, transition } from "./spritePlayback";
import { frameClock, pngTiming, setLoop, withTiming } from "./spriteTiming";

const staged = { delays: [40, 40, 60, 140, 50, 50], enter: 2, exit: 2, duration: 400 };
const plain = { delays: [100, 200], duration: 300 };

it("keeps extra pages local to marked packets and previews each solo extension", async () => {
  const header = new Uint8Array(33);
  new DataView(header.buffer).setUint32(8, 13);
  for (const marked of [undefined, "white-v1", "friends-v1"] as const) {
    const file = withTiming(new Blob([header]), companionPack.clips.map(() => plain), marked);
    const decoded = pngTiming(new DataView(await file.arrayBuffer()), rows.length, file);
    expect(decoded.pack).toBe(marked);
    expect(decoded.tracks).toEqual(companionPack.clips.map(() => plain));
  }
  const { pools, idle } = poolsFor(whitePack.clips, whitePack.rules);
  expect(idle).toEqual([]);
  expect(pools.stroke.map(c => c.row)).toEqual([extra.eager]);
  expect(pools.repeatedClick.map(c => c.row)).toEqual([extra.surprise, extra.startle]);
  expect(pools.hold).toEqual(pools.undo);
  expect(pools.wake[0].row).toBe(extra.curious);
  for (const key of actionKeys) expect(pools[key].length).toBeGreaterThan(0);
  expect(extraClips).toHaveLength(8);
  for (const clip of extraClips) {
    expect(whitePack.clips[clip.row]).toBe(clip);
    expect(linkedPreview.steps).toContainEqual([clip.row, 0]);
  }
});

it("travels through seated, desk and lying poses once and can interrupt at every frame", () => {
  const tracks = companionPack.clips.map(({row}) => row === role.work ? { ...staged, shared: 1 } : row === role.sleep ? staged : plain);
  const path = (row: number, frame: number, to: number) => transition(tracks, { row, frame }, to).map(s => [s.row,s.frame]);
  expect(path(1, 2, extra.curious)).toEqual([[1,4],[1,5],[6,0],[6,1]]);
  expect(path(extra.listening, 5, 1)).toEqual([[6,4],[6,5],[1,0],[1,1]]);
  expect(path(6, 2, extra.curious)).toEqual([]);
  expect(path(extra.curious, 4, extra.listening)).toEqual([]);
  expect(path(6, 1, 1)).toEqual([[6,1],[6,0],[1,0],[1,1]]);
  expect(path(6, 5, extra.listening)).toEqual([[6,5],[6,4]]);
  expect(path(1, 5, extra.eager)).toEqual([[1,5]]);
  for (const {row} of whitePack.clips) for (const {row: to} of whitePack.clips) {
    for (let frame = 0; frame < (tracks[row] ?? plain).delays.length; frame++) {
      const from = { row, frame };
      for (const step of transition(tracks, from, to)) expect(step.ms).toBeGreaterThan(0);
      const clock = playbackClock(tracks, from, to, undefined, tracks[to] ?? plain);
      expect(clock(850)).toMatchObject({ row: to, looping: true });
    }
  }
  for (const {row} of pages.lying) {
    const clock = playbackClock(tracks, {row: role.sleep, frame: 2}, row, undefined, plain);
    expect([0,99,100,299,300].map(ms => clock(ms).frame)).toEqual([0,0,1,1,0]);
  }
});

it("uses the open screen junction and reverses from partial folds without replaying the seat", () => {
  const tracks = Array.from({length: roleCount}, (_, i) => i === role.work ? { ...staged, shared: 1 } : staged);
  const path = (row: number, frame: number, to: number) => transition(tracks, { row, frame }, to).map(s => [s.row,s.frame]);
  expect(path(1, 2, 7)).toEqual([[1,4],[7,0],[7,1]]);
  expect(path(7, 2, 1)).toEqual([[7,4],[7,5],[1,1]]);
  expect(path(8, 2, 0)).toEqual([[8,4],[8,5],[1,5],[0,0],[0,1]]);
  expect(path(1, 5, 8)).toEqual([[1,5],[8,0],[8,1]]);
  expect(path(1, 0, 0)).toEqual([[1,0],[0,0],[0,1]]);
  expect(path(9, 2, 10)).toEqual([]);
  for (let from = 0; from < roleCount; from++) for (let frame = 0; frame < 6; frame++) {
    for (let to = 0; to < roleCount; to++) {
      const clock = playbackClock(tracks, { row: from, frame }, to);
      const result = clock(850);
      expect(result.row === to && result.looping && result.remaining > 0).toBe(true);
    }
  }
});

it("retains portable desk markers, validates boundaries and never selects extra poses as random idle", async () => {
  const header = new Uint8Array(33);
  new DataView(header.buffer).setUint32(8, 13);
  const read = async (shared: number, at: number = role.work) => {
    const tracks = companionPack.clips.map(({row}) => row === at ? { ...staged, shared } : plain);
    const png = withTiming(new Blob([header]), tracks);
    return pngTiming(new DataView(await png.arrayBuffer()), rows.length, png).tracks;
  };
  const work = (await read(2))![1];
  expect(work.shared).toBe(2);
  expect(setLoop(work, 1, 3).shared).toBe(1);
  expect(setLoop(work, 0, 5).shared).toBeUndefined();
  for (const invalid of [0, 3, -1, 1.5]) await expect(read(invalid)).rejects.toThrow("无效");
  await expect(read(1, 2)).rejects.toThrow("无效");
  expect(poolsFor(companionPack.clips, companionPack.rules).idle).toEqual([]);
});

it("exits once through neutral, enters once and loops only the retimed middle", () => {
  const clock = playbackClock([staged, staged], { row: 0, frame: 2 }, 1);
  expect([0, 50, 100, 140, 180, 300, 580, 980].map(ms => {
    const { row, frame, looping } = clock(ms);
    return [row, frame, looping];
  })).toEqual([[0,4,false],[0,5,false],[1,0,false],[1,1,false],[1,2,true],[1,3,true],[1,2,true],[1,2,true]]);
  expect(playbackClock([plain], undefined, 0)(300)).toEqual({ row: 0, frame: 0, remaining: 100, looping: true });
});

it("reverses partial motion, discards stale targets and caps the time to react", () => {
  const tracks = [staged, staged, plain];
  const phases = (frame: number, to: number) => transition(tracks, { row: 0, frame }, to).map(s => s.frame);
  expect(phases(1, 2)).toEqual([1,0]);
  expect(phases(4, 0)).toEqual([4]);
  expect(phases(5, 2)).toEqual([5]);
  expect(playbackClock([{ ...staged, delays: [4000, 4000, 60, 140, 50, 50] }], undefined, 0)(850).looping).toBe(true);
  expect(playbackClock(tracks, undefined, 0, 3)(0).frame).toBe(3);
  expect(playbackClock(tracks, undefined, 0, 4)(180).frame).toBe(2);
});

it("round-trips optional sleep and rejects ambiguous or empty loop ranges", async () => {
  const header = new Uint8Array(33);
  new DataView(header.buffer).setUint32(8, 13);
  const read = async (extra: object[]) => {
    const file = withTiming(new Blob([header]), [...rows.map(() => plain), ...extra.map(t => ({ ...staged, ...t }))]);
    return pngTiming(new DataView(await file.arrayBuffer()), rows.length, file).tracks;
  };
  expect((await read([staged]))?.[sleepRow]).toEqual(staged);
  expect(poolsFor(sleepPack.clips, sleepPack.rules).pools.doze[0].row).toBe(sleepRow);
  for (const invalid of [[{ enter: -1 }], [{ exit: 4 }], [{ enter: 1.5 }], [{}, {}]]) {
    await expect(read(invalid)).rejects.toThrow("无效");
  }
});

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

it("indexes each live action once, with separate source counts and actual trigger candidates", () => {
  const guide = spriteGuide(13, "friends-v1");
  expect(guide.sourceCount).toBe(72);
  expect(guide.categories.map(c => c.count)).toEqual([13, 18, 23, 24]);
  const rows = guide.categories.flatMap(c => c.groups.flatMap(g => g.rows));
  expect(rows.sort((a, b) => a - b)).toEqual(guide.clips.map(c => c.row));
  expect(guide.usage.every(labels => labels.size > 0)).toBe(true);
  expect(guide.usage[role.work]).toContain("工作接力");
  expect(guide.usage[guide.clips.find(c => c.label === "吃饭")!.row]).toContain("12:00–13:00");
  const white = spriteGuide(13, "white-v1");
  expect(white.sourceCount).toBe(15);
  expect(white.categories.map(c => c.count)).toEqual([13, 8]);
  expect(white.usage[role.done].size).toBe(0);
  expect(white.usage[role.cheer]).toContain("任务完成");
  for (const count of [6, 7, 13]) {
    const local = spriteGuide(count);
    expect(local.sourceCount).toBe(0);
    expect(local.clips).toHaveLength(count);
  }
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
