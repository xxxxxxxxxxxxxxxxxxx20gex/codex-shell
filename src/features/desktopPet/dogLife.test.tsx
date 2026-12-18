// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { actorOf, atlasClips, baseSources, dog, pages } from "./dogAtlas";
import { day, friendsGesture, friendsPack, sameCast, stories, thinkingRow, workShifts } from "./dogLife";
import { role } from "./companion";
import { curated, picks } from "./petCatalog";
import { actionKeys, isMealPreset, poolsFor, type Clip } from "./petRules";
import { companionPack, whitePack, type Sprite } from "./sprite";
import { performanceTrack, transition, playbackClock, stagedStartLimit } from "./spritePlayback";
import { PetPlayer, type PetControls } from "./PetPlayer";
import * as sheets from "./useActionSheet";
import { usePetCue } from "./usePetCue";
import { SpriteFrame } from "./SpriteFrame";
import type { WorkspacePhase } from "@xizhou/plugin-api";

vi.mock("@tauri-apps/api/core", () => ({ invoke: () => new Promise(() => {}) }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const { clips, rules } = friendsPack;
const { pools, byName, themed } = poolsFor(clips, rules);
const tracks = companionPack.clips.map(({row}) => row === role.idle ? { delays: [500, 500], duration: 1000 } : ({ delays: [55, 55, 500, 500, 55, 55], enter: 2, exit: 2,
  duration: 1000, ...(row === role.work && { shared: 1 }) }));

it("registers every source exactly once with the right cast and a stable key", () => {
  const tags = [...baseSources.map(name => `小白/${name}`), ...atlasClips.map(clip => clip.tag)];
  expect(tags).toHaveLength(72);
  expect(new Set(tags)).toEqual(curated);
  expect(new Set(Object.values(dog)).size).toBe(atlasClips.length);
  for (const page of Object.values(pages)) {
    expect(new Set(page.map(p => p.actor)).size).toBe(1);
    for (const pose of page) {
      expect(clips[pose.row]).toMatchObject({tag: pose.tag, label: pose.label});
      expect(actorOf(pose.row)).toBe(pose.actor);
    }
  }
  expect(actorOf(dog.pairWork)).toBe("双狗");
  expect(actorOf(dog.pairRest)).toBe("双狗");
  expect(atlasClips.filter(c => actorOf(c.row) === "小白")).toHaveLength(18);
  expect(atlasClips.filter(c => actorOf(c.row) === "小黄")).toHaveLength(23);
});

it("routes every action through live events, gestures, meals or scenes, without counting manual preview", () => {
  for (const key of actionKeys) expect(pools[key].length, key).toBeGreaterThan(0);
  const reachable = new Set<number | undefined>();
  function include(options: Clip[]) { for (const clip of options) reachable.add(clip.row); }
  for (const key of actionKeys) {
    if (!["hover", "hold", "drag", "stroke", "repeatedClick", "working"].includes(key)) include(pools[key]);
  }
  for (const { rest, visit, tired } of day) {
    reachable.add(rest);
    for (const row of [tired, ...visit.flat()]) {
      expect(actorOf(row)).toBe(actorOf(rest));
      reachable.add(row);
    }
    for (const kind of ["click", "stroke", "hover", "hold", "repeatedClick", "puzzled", "drag"] as const) {
      include(friendsGesture(kind, rest, false, kind === "click" || kind === "puzzled" ? [] : pools[kind]));
    }
    for (const key of ["typing", "wake", "doze"] as const) {
      expect(sameCast(pools[key], rest).every(clip => actorOf(clip.row!) === actorOf(rest))).toBe(true);
    }
  }
  for (const row of day[0].visit.flat()) expect(whitePack.clips[row]?.row).toBe(row);
  for (const row of workShifts.flat()) {
    reachable.add(row);
    reachable.add(thinkingRow(row));
    include(friendsGesture("click", row, true, []));
  }
  include(themed(picks.celebrate)); include(themed(picks.comfort));
  for (const slot of rules.windows) {
    const clip = byName.get(slot.clip)!;
    expect(isMealPreset(slot, clip)).toBe(true);
    reachable.add(clip.row);
  }
  expect(clips.filter(c => !reachable.has(c.row))).toEqual([]);
  for (const { steps } of stories) for (const [row] of steps) expect(clips[row]).toBeDefined();
});

it("closes props before a partner joins and can reverse a half-finished arrival", () => {
  const path = (row: number, frame: number, to: number) => transition(tracks, {row,frame}, to).map(s=>[s.row,s.frame]);
  expect(path(role.work,2,dog.pairWork)).toEqual([[1,4],[1,5],...[0,1,2,3,4,5,6,7].map(i=>[dog.friends,i])]);
  expect(path(dog.friends,2,role.work)).toEqual([[dog.friends,2],[dog.friends,1],[dog.friends,0],[1,0],[1,1]]);
  expect(path(dog.friends,7,role.idle)).toEqual([7,6,5,4,3,2,1,0].map(i=>[dog.friends,i]));
  expect(path(role.idle,0,dog.friends)).toEqual([]);
  expect(path(dog.write,2,dog.hug)).toEqual([]);
  expect(path(dog.highFive,2,dog.write)).toEqual([11,10,9,8,7,6,5].map(i=>[dog.reassure,i]));
  expect(path(dog.handshake,2,dog.write)).toEqual([7,6,5,4,3,2,1,0].map(i=>[dog.hug,i]));
  expect(transition(tracks, {row: role.idle, frame: 0}, dog.highFive).some(s => s.mirror)).toBe(false);
  const mirrored = transition(tracks, {row: role.idle, frame: 0}, dog.handshake);
  expect(mirrored.every(s => s.mirror)).toBe(true);
  expect(transition(tracks, mirrored[2], role.idle)).toEqual(mirrored.slice(0, 3).reverse());
  expect(transition(tracks, mirrored[2], dog.write)[0].row).toBe(dog.hug);
  for (const { row } of clips) for (const { row: to } of clips) {
    for (const [pace, limit] of [["direct", 850], ["auto", 2450], ["gesture", 2450]] as const) {
      const clock = playbackClock(tracks, { row, frame: 2 }, to, undefined, tracks[to] ?? tracks[0], { pace });
      expect(clock(limit)).toMatchObject({ row: to, looping: true });
    }
  }
});

it("holds the final sleeping pose instead of unpacking the blanket every loop", () => {
  const pose = pages.whiteBed.find(p => p.row === dog.blanket)!;
  const track = { delays: [50, 180, 70], duration: 300 };
  const frame = playbackClock(tracks, undefined, pose.row, undefined, track, { settle: pose.settle });
  expect(frame(50)).toMatchObject({ frame: 1, remaining: 180 });
  expect(frame(300)).toMatchObject({ frame: 2, resting: 0 });
  expect(frame(180_000)).toMatchObject({ frame: 2, resting: 179_700 });
});

it("holds the landing on a two-part entrance except for urgent feedback", () => {
  const handoff = 7 * 130 + 540 + 7 * 104 + 260;
  for (const [pace, budget] of [["direct", 850], ["auto", handoff], ["gesture", handoff]] as const) {
    const clock = playbackClock(tracks, { row: dog.drink, frame: 0 }, dog.alert, undefined, tracks[0], { pace });
    if (pace !== "direct") {
      const landing = clock(1000);
      expect(landing).toMatchObject({row:dog.friends, frame:7});
      expect(landing.remaining).toBeGreaterThan(350);
    }
    expect(clock(budget - 1)).toMatchObject({ looping: false, remaining: 1 });
    expect(clock(budget)).toMatchObject({ looping: true, frame: 0 });
  }
});

it("spaces quick drawings, holds the last one and preserves edited speeds and source data", () => {
  const source = { delays: [50, 70, 1000, 80, 60], enter: 1, exit: 1, duration: 1150 };
  const paced = performanceTrack(source, dog.ears);
  expect(paced.delays).toEqual([50, 91, 1000, 450, 60]);
  expect(paced.duration).toBe(1541);
  expect(source.delays).toEqual([50, 70, 1000, 80, 60]);
  const edited = { ...source, duration: 900 };
  expect(performanceTrack(edited, role.work)).toBe(edited);
  expect(performanceTrack(source, role.sleep)).toBe(source);
  const start = {row: role.idle, frame: 0};
  const sequence = playbackClock(tracks, start, dog.ears, undefined, paced, { pace: "story" });
  expect(sequence(0).frame).toBe(1);
  expect(sequence(1541)).toMatchObject({frame:3, resting:0});
  const slow = tracks.map(t => ({...t, delays:t.delays.map(() => 500)}));
  const play = (pace: "direct" | "auto") => playbackClock(slow, start, role.work, undefined, slow[1], { pace });
  expect(play("direct")(850).looping).toBe(true);
  expect(play("auto")(850).looping).toBe(false);
  expect(play("auto")(1650).looping).toBe(true);
});

it("repeats complete short cycles for stories and keeps their original cell indices", () => {
  for (const [row, count, ms, passes] of [[dog.handshake,5,100,3], [dog.applause,6,70,3],
    [dog.cheek,6,80,3], [dog.poke,8,80,2], [dog.ready,8,80,2]]) {
    const source = { delays: Array<number>(count).fill(ms), duration: count * ms };
    const track = performanceTrack(source, row, "story");
    expect(track.passes).toBe(passes);
    expect(track.duration).toBeGreaterThanOrEqual(1400);
    expect(track.duration).toBeLessThanOrEqual(2000);
    const clock = playbackClock(tracks, undefined, row, undefined, track, { pace: "story" });
    for (let i = 0; i < count * passes; i++) expect(clock(i * track.delays[0]).frame).toBe(i % count);
    expect(clock(track.duration)).toMatchObject({ frame: count - 1, resting: 0 });
    expect(performanceTrack(source, dog.hug, "story").passes).toBeUndefined();
    for (const pace of ["direct", "auto", "gesture"] as const) {
      expect(performanceTrack(source, row, pace).duration).toBe(track.duration / passes);
    }
  }
});

it("replays seamless idle cycles only during visits, without multiplying short feedback or repeating arrivals", () => {
  for (const [row, count, ms, passes] of [[dog.ears,12,90,3], [dog.cushion,14,100,3], [dog.pat,11,100,3],
    [dog.rub,9,100,4], [dog.cheek,6,80,6], [dog.ready,8,80,5]]) {
    const source = { delays: Array<number>(count).fill(ms), duration: count * ms };
    const track = performanceTrack(source, row, "visit");
    expect(track.passes).toBe(passes);
    expect(track.duration).toBe(count * Math.round(ms * 1.3) * passes);
    const clock = playbackClock(tracks, undefined, row, undefined, track, { pace: "visit" });
    for (let i = 0; i < count * passes; i++) expect(clock(i * track.delays[0]).frame).toBe(i % count);
    expect(clock(track.duration)).toMatchObject({ frame: count - 1, resting: 0 });
    for (const pace of ["direct", "auto", "gesture"] as const) {
      expect(performanceTrack(source, row, pace)).toEqual(performanceTrack(source, row));
    }
  }
  for (const row of [role.stretch, dog.watch, dog.sleepyHug, dog.close, dog.reassure, dog.friends]) {
    expect(performanceTrack(tracks[0], row, "visit").passes).toBeUndefined();
  }
  const edited = { ...tracks[0], duration: 650 };
  expect(performanceTrack(edited, dog.ears, "visit")).toBe(edited);
});

it("draws all three solo ear cycles, then rests, and cancels the next replay on click", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  vi.spyOn(Math, "random").mockReturnValue(0);
  const start = Date.now();
  vi.spyOn(performance, "now").mockImplementation(() => Date.now() - start);
  const canvas = document.createElement("canvas");
  const sheet = { canvas: document.createElement("canvas"), tracks: [tracks[0], { delays: Array<number>(12).fill(90), duration: 1080 }] };
  vi.spyOn(sheets, "useActionSheet").mockImplementation(row => {
    const index = pages.whiteRest.findIndex(p => p.row === row);
    return { sheet: index < 0 ? undefined : sheet, index, pose: pages.whiteRest[index], meeting: undefined, failed: false };
  });
  const cells: number[] = [];
  const drawImage = (image: HTMLCanvasElement, x: number, y: number) => {
    if (image !== sheet.canvas) return;
    const cell = (y - 8) / 256 * 8 + (x - 8) / 256;
    if (cells[cells.length - 1] !== cell) cells.push(cell);
  };
  vi.spyOn(canvas.constructor.prototype, "getContext").mockReturnValue({ clearRect: vi.fn(), drawImage, resetTransform: vi.fn(), setTransform: vi.fn() });
  const sprite: Sprite = { canvas, png: new Blob(), columns: 8, pack: "white-v1", tracks };
  const view = render(<PetPlayer sprite={sprite} clips={clips} rules={rules} />);
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const pose = () => view.getByRole("img").getAttribute("aria-label");
  advance(10_000);
  advance(299);
  expect(cells).toEqual([]);
  advance(4212);
  expect(cells).toEqual(Array.from({ length: 36 }, (_, i) => 2 + i % 12));
  expect(pose()).toBe("甩耳朵");
  advance(1);
  expect(pose()).toBe("待机");
  advance(60_000 - 14_512);
  advance(10_000);
  advance(2200);
  expect(pose()).toBe("甩耳朵");
  fireEvent.click(view.getByRole("button"));
  advance(319);
  expect(pose()).toBe("甩耳朵");
  advance(1);
  expect(pose()).toBe("等待");
  const drawn = cells.length;
  advance(6000);
  expect(cells).toHaveLength(drawn);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("finishes the five-frame glance, then waves once without skipping or wrapping after a late tick", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  vi.spyOn(Math, "random").mockReturnValue(0);
  const start = Date.now();
  let delay = 0;
  vi.spyOn(performance, "now").mockImplementation(() => Date.now() - start + delay);
  const canvas = document.createElement("canvas");
  const cells: number[] = [];
  const drawImage = (_: unknown, x: number, y: number) => cells.push((y * 8 + x) / 256);
  vi.spyOn(canvas.constructor.prototype, "getContext").mockReturnValue({ clearRect: vi.fn(), drawImage, resetTransform: vi.fn(), setTransform: vi.fn() });
  const frames = tracks.map(() => tracks[0]);
  frames[role.wait] = { delays: [500,80,80,80,1500], duration: 2240 };
  frames[role.wave] = { delays: Array<number>(12).fill(100), duration: 1200 };
  const sprite: Sprite = { canvas, png: new Blob(), columns: 8, pack: "friends-v1", tracks: frames };
  const view = render(<PetPlayer sprite={sprite} clips={clips} rules={rules} />);
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  fireEvent.click(view.getByRole("button"));
  advance(320);
  // A second tap just outside the burst window must not restart the glance.
  advance(140);
  fireEvent.click(view.getByRole("button"));
  advance(320);
  advance(331);
  expect(cells).toEqual([0,4,5,6,7,8]);
  advance(1);
  delay = 380;
  advance(1880);
  expect(cells.slice(6)).toEqual(Array.from({length:12}, (_, i) => 13 + i));
  advance(299);
  expect(cells[cells.length - 1]).toBe(24);
  advance(1);
  expect(cells[cells.length - 1]).toBe(0);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("lets the floating menu replace a gesture even while incidental taps are ignored", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  vi.spyOn(Math, "random").mockReturnValue(0);
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "friends-v1", tracks };
  const controls: { current: PetControls | null } = { current: null };
  const view = render(<PetPlayer ref={controls} sprite={sprite} clips={clips} rules={rules} />);
  const player = view.getByRole("button");
  const pose = () => view.getByRole("img").getAttribute("aria-label");
  fireEvent.pointerDown(player, {button:0});
  act(() => vi.advanceTimersByTime(600));
  fireEvent.pointerUp(player);
  expect(pose()).toBe("疑问");
  fireEvent.click(player);
  act(() => vi.advanceTimersByTime(320));
  expect(pose()).toBe("疑问");
  act(() => controls.current!.change());
  expect(pose()).toBe("等待");
});

it("continues the quiet handoff during long naps and wakes the dog still on screen", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  vi.spyOn(Math, "random").mockReturnValue(0);
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "friends-v1", tracks };
  const view = render(<PetPlayer sprite={sprite} clips={clips} rules={rules} />);
  const pose = () => view.getByRole("img").getAttribute("aria-label");
  act(() => vi.advanceTimersByTime(597_000));
  act(() => vi.advanceTimersByTime(3000));
  expect(pose()).toBe("躺躺");
  act(() => vi.advanceTimersByTime(180_000));
  expect(pose()).toBe("钻被窝");
  fireEvent.click(view.getByRole("button"));
  act(() => vi.advanceTimersByTime(320));
  expect(pose()).toBe("醒来");
  act(() => vi.advanceTimersByTime(stagedStartLimit));
  expect(pose()).toBe("晃脚脚");
});

it("spaces two visits per minute, drops the follow-up on typing and keeps the next solo nap", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  vi.spyOn(Math, "random").mockReturnValue(0);
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "friends-v1", tracks };
  const show = (typing: boolean) => <PetPlayer sprite={sprite} clips={clips} rules={rules} typing={typing} />;
  const view = render(show(false));
  const pose = () => view.getByRole("img").getAttribute("aria-label");
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  advance(9999);
  expect(pose()).toBe("待机");
  advance(1);
  expect(pose()).toBe("甩耳朵");
  advance(12_000);
  expect(pose()).toBe("待机");
  advance(13_000);
  expect(pose()).toBe("伸懒腰");
  view.rerender(show(true));
  advance(519);
  expect(pose()).toBe("伸懒腰");
  advance(1);
  expect(pose()).toBe("等待");
  advance(9480);
  expect(pose()).toBe("等待");
  view.rerender(show(false));
  expect(pose()).toBe("待机");
  advance(180_000);
  view.rerender(show(true));
  advance(2400);
  view.rerender(show(false));
  advance(597_000);
  expect(pose()).toBe("犯困");
  advance(3000);
  expect(pose()).toBe("睡觉");
});

it("leaves time for yellow to finish yawning and cancels bedtime when work resumes", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  vi.spyOn(Math, "random").mockReturnValue(0);
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "friends-v1", tracks };
  const show = (phase: WorkspacePhase) => <PetPlayer sprite={sprite} clips={clips} rules={rules} phase={phase} />;
  const view = render(show("idle"));
  const pose = () => view.getByRole("img").getAttribute("aria-label");
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  advance(60_000);
  view.rerender(show("working"));
  view.rerender(show("idle"));
  advance(595_000);
  expect(pose()).toBe("困");
  advance(4999);
  expect(pose()).toBe("困");
  view.rerender(show("working"));
  advance(1);
  expect(pose()).toBe("工作");
});

it("advances a visit only after drawing a full clip and drops the entire tail on interruption", () => {
  vi.useFakeTimers();
  const visit = renderHook(() => usePetCue(false));
  const play = () => act(() => visit.result.current.play("visit", "stretch", 1, "rest"));
  const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  play();
  tick(650);
  act(() => visit.result.current.cue!.ready!(1750));
  tick(1749);
  expect(visit.result.current.cue?.name).toBe("stretch");
  tick(1);
  expect(visit.result.current.cue?.name).toBe("rest");
  act(() => visit.result.current.clear());
  play();
  const late = visit.result.current.cue!.ready!;
  act(() => visit.result.current.play("approval", "wait"));
  act(() => late(450));
  play();
  tick(1500);
  expect(visit.result.current.cue?.name).toBe("wait");
  tick(1500);
  expect(visit.result.current.cue).toBeNull();
  play();
  tick(3000);
  expect(visit.result.current.cue).toBeNull();
});

it("lets the canvas finish a delayed visit and ignores stale or missing completions", () => {
  vi.useFakeTimers();
  const visit = renderHook(() => usePetCue(false));
  const start = () => {
    act(() => visit.result.current.play("visit", "stretch", 1, "rest"));
    const end = vi.fn();
    act(() => visit.result.current.cue!.ready!(1600, end));
    expect(end).toHaveBeenCalledWith(1600, expect.any(Function));
    return end.mock.calls[0][1] as () => void;
  };
  const first = start();
  act(() => vi.advanceTimersByTime(2000));
  expect(visit.result.current.cue?.name).toBe("stretch");
  act(first);
  expect(visit.result.current.cue?.name).toBe("rest");
  act(() => visit.result.current.clear());
  const late = start();
  act(() => visit.result.current.play("approval", "wait"));
  act(late);
  expect(visit.result.current.cue?.name).toBe("wait");
  act(() => visit.result.current.clear());
  start();
  act(() => vi.advanceTimersByTime(12_000));
  expect(visit.result.current.cue).toBeNull();
});

it("buffers a change without acknowledging stale frames and lets direct feedback interrupt immediately", () => {
  vi.useFakeTimers();
  const canvas = document.createElement("canvas");
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn(), resetTransform: vi.fn(), setTransform: vi.fn() };
  vi.spyOn(canvas.constructor.prototype, "getContext").mockReturnValue(ctx);
  const sprite: Sprite = { canvas, png: new Blob(), columns: 8, pack: "friends-v1", tracks: tracks.map(() => tracks[0]) };
  const ready = vi.fn();
  const show = (row: number, pace: "auto" | "direct" = "auto") => <SpriteFrame sprite={sprite} row={row} pace={pace} onReady={ready} />;
  const view = render(show(role.idle));
  view.rerender(show(role.stretch));
  act(() => vi.advanceTimersByTime(299));
  expect(ctx.drawImage).toHaveBeenCalledTimes(1);
  expect(ready).toHaveBeenCalledTimes(1);
  view.rerender(show(role.wave, "direct"));
  expect(ctx.drawImage).toHaveBeenCalledTimes(2);
  view.rerender(show(role.wait));
  act(() => vi.advanceTimersByTime(300));
  expect(ctx.drawImage).toHaveBeenCalledTimes(3);
  expect(ready).toHaveBeenCalledTimes(3);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("rests with the current partner, wakes on input, switches work, and drops stale actions on approval", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "friends-v1", tracks };
  const show = (phase: WorkspacePhase, thinking = false) => <PetPlayer sprite={sprite} clips={clips} rules={rules} phase={phase} thinking={thinking} />;
  const view = render(show("idle"));
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const pose = () => view.getByRole("img").getAttribute("aria-label");
  expect(pose()).toBe("待机");
  advance(60_000); advance(4000);
  expect(pose()).toBe("一起趴趴");
  advance(56_000); advance(4000);
  expect(pose()).toBe("晃脚脚");
  fireEvent.click(view.getByRole("button"));
  advance(320);
  expect(pose()).toBe("在");
  view.rerender(show("working"));
  expect(pose()).toBe("工作");
  advance(25_000);
  view.rerender(show("working", true));
  advance(520);
  advance(3000);
  view.rerender(show("working"));
  advance(19_479);
  expect(pose()).toBe("思考");
  advance(1);
  expect(pose()).toBe("一起读书");
  // No sheet resolves in this fixture: handoffs resume on the staged load guard.
  advance(stagedStartLimit);
  expect(pose()).toBe("写字");
  view.rerender(show("working", true));
  advance(520);
  expect(pose()).toBe("有了");
  view.rerender(show("working"));
  advance(1800);
  advance(45_000 - stagedStartLimit - 520);
  expect(pose()).toBe("记下");
  advance(stagedStartLimit);
  expect(pose()).toBe("一起读书");
  advance(45_000 - stagedStartLimit);
  expect(pose()).toBe("看书");
  advance(stagedStartLimit);
  expect(pose()).toBe("记下");
  advance(45_000 - stagedStartLimit);
  expect(pose()).toBe("工作");
  view.rerender(show("waitingOnApproval"));
  expect(pose()).toBe("期待");
  random.mockReturnValue(.99);
  advance(90_000);
  expect(pose()).toBe("戳戳");
  advance(stagedStartLimit);
  expect(pose()).toBe("一起趴趴");
  random.mockReturnValue(0);
  view.rerender(show("idle"));
  advance(597_000); advance(3000);
  expect(pose()).toBe("躺躺");
  fireEvent.click(view.getByRole("button"));
  advance(320);
  expect(pose()).toBe("握手");
  view.rerender(show("working"));
  expect(pose()).toBe("工作");
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
