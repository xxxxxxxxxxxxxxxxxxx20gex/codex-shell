// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { actorOf, atlasClips, baseSources, dog, pages } from "./dogAtlas";
import { day, friendsGesture, friendsPack, sameCast, stories, thinkingRow } from "./dogLife";
import { role } from "./companion";
import { curated, picks } from "./petCatalog";
import { actionKeys, isMealPreset, poolsFor, type Clip } from "./petRules";
import { companionPack, type Sprite } from "./sprite";
import { transition, playbackClock } from "./spritePlayback";
import { PetPlayer } from "./PetPlayer";
import type { WorkspacePhase } from "../../plugins/api";

vi.mock("@tauri-apps/api/core", () => ({ invoke: () => new Promise(() => {}) }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const { clips, rules } = friendsPack;
const { pools, byName, themed } = poolsFor(clips, rules);
const tracks = companionPack.clips.map(({row}) => row === role.idle ? { delays: [500, 500], duration: 1000 } : ({ delays: [55, 55, 500, 500, 55, 55], enter: 2, exit: 2,
  duration: 1000, ...(row === role.work && { shared: 1 }) }));

it("registers every source exactly once with the right cast and a stable key", () => {
  const tags = [...baseSources.map(name => `小白/${name}`), ...atlasClips.map(clip => clip.tag)];
  expect(tags).toHaveLength(75);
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
  expect(atlasClips.filter(c => actorOf(c.row) === "小黄")).toHaveLength(25);
});

it("routes every extension through a live event, gesture, meal or day scene, without counting manual preview", () => {
  for (const key of actionKeys) expect(pools[key].length, key).toBeGreaterThan(0);
  const reachable = new Set<number | undefined>();
  function include(options: Clip[]) { for (const clip of options) reachable.add(clip.row); }
  for (const key of actionKeys) {
    if (!["hover", "hold", "drag", "stroke", "repeatedClick"].includes(key)) include(pools[key]);
  }
  for (const { rest, visit } of day) {
    reachable.add(rest);
    visit.forEach(row => reachable.add(row));
    for (const kind of ["click", "stroke", "hover", "hold", "repeatedClick", "puzzled", "drag"] as const) {
      include(friendsGesture(kind, rest, false, kind === "click" || kind === "puzzled" ? [] : pools[kind]));
    }
    for (const key of ["typing", "wake", "doze"] as const) {
      expect(sameCast(pools[key], rest).every(clip => actorOf(clip.row!) === actorOf(rest))).toBe(true);
    }
  }
  for (const c of pools.working) reachable.add(thinkingRow(c.row!));
  include(themed(picks.celebrate)); include(themed(picks.comfort));
  for (const slot of rules.windows) {
    const clip = byName.get(slot.clip)!;
    expect(isMealPreset(slot, clip)).toBe(true);
    reachable.add(clip.row);
  }
  expect(atlasClips.filter(c => !reachable.has(c.row))).toEqual([]);
  for (const { steps } of stories) for (const [row] of steps) expect(clips[row]).toBeDefined();
});

it("closes props before a partner joins and can reverse a half-finished arrival", () => {
  const path = (row: number, frame: number, to: number) => transition(tracks, {row,frame}, to).map(s=>[s.row,s.frame]);
  expect(path(role.work,2,dog.pairWork)).toEqual([[1,4],[1,5],...[0,1,2,3,4].map(i=>[dog.peek,i])]);
  expect(path(dog.peek,2,role.work)).toEqual([[dog.peek,2],[dog.peek,1],[dog.peek,0],[1,0],[1,1]]);
  expect(path(dog.write,2,dog.hug)).toEqual([]);
  expect(path(dog.highFive,2,dog.write)).toEqual([10,9,8,7,6,5].map(i=>[dog.reassure,i]));
  expect(transition(tracks, {row: role.idle, frame: 0}, dog.highFive).every(s => s.mirror)).toBe(true);
  expect(transition(tracks, {row: role.idle, frame: 0}, dog.handshake).some(s => s.mirror)).toBe(false);
  for (const { row } of clips) for (const { row: to } of clips) {
    const clock = playbackClock(tracks, { row, frame: 2 }, to, undefined, tracks[to] ?? tracks[0]);
    expect(clock(850)).toMatchObject({ row: to, looping: true });
  }
});

it("holds the final sleeping pose instead of unpacking the blanket every loop", () => {
  const pose = pages.whiteBed.find(p => p.row === dog.blanket)!;
  const track = { delays: [50, 180, 70], duration: 300 };
  const frame = playbackClock(tracks, undefined, pose.row, undefined, track, pose.settle);
  expect(frame(50)).toMatchObject({ frame: 1, remaining: 180 });
  expect(frame(300)).toMatchObject({ frame: 2, resting: 0 });
  expect(frame(180_000)).toMatchObject({ frame: 2, resting: 179_700 });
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
  expect(pose()).toBe("醒来");
  act(() => vi.advanceTimersByTime(5000));
  expect(pose()).toBe("看看");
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
  expect(pose()).toBe("看看");
  fireEvent.click(view.getByRole("button"));
  expect(pose()).toBe("在");
  view.rerender(show("working"));
  expect(pose()).toBe("工作");
  advance(25_000);
  view.rerender(show("working", true));
  advance(3000);
  view.rerender(show("working"));
  advance(19_999);
  expect(pose()).not.toBe("看书");
  advance(1);
  expect(pose()).toBe("看书");
  view.rerender(show("working", true));
  expect(pose()).toBe("等待");
  view.rerender(show("waitingOnApproval"));
  expect(pose()).toBe("期待");
  random.mockReturnValue(.99);
  advance(90_000);
  expect(pose()).toBe("戳戳");
  advance(3000);
  expect(pose()).toBe("一起趴趴");
  random.mockReturnValue(0);
  view.rerender(show("idle"));
  advance(597_000); advance(3000);
  expect(pose()).toBe("躺躺");
  fireEvent.click(view.getByRole("button"));
  expect(pose()).toBe("握手");
  view.rerender(show("working"));
  expect(pose()).toBe("工作");
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
