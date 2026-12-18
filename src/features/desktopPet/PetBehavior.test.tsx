// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reportActivity, watchActivity } from "../../plugins/workspaceActivity";
import { PetPlayer } from "./PetPlayer";
import { usePetReaction } from "./usePetReaction";
import { curated, picks } from "./petCatalog";
import { defaultRules, type Clip } from "./petRules";

vi.mock("./PetImage", () => ({ PetImage: ({clip, onReady}: {clip: Clip; onReady?: (ms:number) => void}) =>
  <img alt="" src={clip.name} onLoad={()=>onReady?.(640)} /> }));
const clips = [...curated].sort().map(tag => ({name:tag, tag}));
const rules = {...defaultRules(clips), role:"双狗", initial:"小金毛/待机/趴趴_9弹"};
const button = () => screen.getByRole("button");
const image = () => button().querySelector("img")!;
const current = () => image().getAttribute("src")!;
const tick = (ms: number) => act(()=>vi.advanceTimersByTime(ms));
const click = () => fireEvent.click(button(), {detail:1});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026,11,17,8,0));
  vi.spyOn(Math,"random").mockReturnValue(0.25);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it("plays a short approval cue even with one candidate, rests and reminds without polling", () => {
  const view = render(<PetPlayer clips={clips} rules={rules} phase="waitingOnApproval" />);
  expect(current()).toContain("戳戳");
  fireEvent.load(image());
  tick(1919);
  expect(current()).toContain("戳戳");
  tick(1);
  expect(current()).toBe(rules.initial);
  tick(88_080);
  expect(current()).toContain("戳戳");
  view.rerender(<PetPlayer clips={clips} rules={rules} phase="working" />);
  expect(picks.working).toContain(current());
  tick(90_000);
  expect(picks.working).toContain(current());
});

it("limits preset meals to a short visit, preserving custom times and user-selected clips", () => {
  vi.setSystemTime(new Date(2026,11,17,11,59,59));
  const white = {...defaultRules(clips), role:"小白"};
  const view = render(<PetPlayer clips={clips} rules={white} />);
  tick(1000);
  expect(picks.meal).toContain(current());
  tick(3000);
  expect(picks.meal).not.toContain(current());
  click();
  tick(5000);
  expect(picks.meal).not.toContain(current());
  view.unmount();
  render(<PetPlayer clips={clips} rules={{...white,windows:[{from:"11:58",to:"12:10",clip:picks.meal[0]}]}} />);
  tick(60_000);
  expect(current()).toBe(picks.meal[0]);
});

it("recognizes unpressed strokes, long presses and escalating clicks without a click after holding", () => {
  render(<PetPlayer clips={clips} rules={rules} />);
  fireEvent.pointerOver(button(),{clientX:0});
  for (const clientX of [50,10,60]) fireEvent.pointerMove(button(),{clientX});
  const stroke = current();
  expect(picks.stroke).toContain(stroke);
  tick(350);
  expect(current()).toBe(stroke);
  fireEvent.pointerDown(button(),{button:0});
  tick(600);
  expect(picks.hold).toContain(current());
  fireEvent.pointerUp(button());
  click();
  expect(picks.hold).toContain(current());
  for (let i=1;i<=4;i++) {
    fireEvent.pointerDown(button(), {button:0});
    fireEvent.pointerUp(button());
    click();
    if (i===1) expect(picks.tap).toContain(current());
    if (i===2) expect(picks.repeatedClick).toContain(current());
  }
  expect(picks.puzzled).toContain(current());
});

it("discards a press across phases and never turns a rejected hold into a click", () => {
  const view = render(<PetPlayer clips={clips} rules={rules} phase="working" />);
  fireEvent.pointerDown(button(), {button:0});
  tick(450);
  view.rerender(<PetPlayer clips={clips} rules={rules} phase="waitingOnApproval" />);
  const approval = current();
  tick(200);
  fireEvent.pointerUp(button());
  click();
  expect(current()).toBe(approval);
  view.rerender(<PetPlayer clips={clips} rules={rules} reaction={{kind:"turnFailed"}} />);
  const failure = current();
  expect(picks.turnFailed).toContain(failure);
  fireEvent.pointerDown(button(), {button:0});
  tick(650);
  fireEvent.pointerUp(button());
  click();
  expect(current()).toBe(failure);
  fireEvent.pointerDown(button(), {button:0});
  fireEvent.pointerUp(button());
  click();
  expect(picks.tap).toContain(current());
});

it("settles before sleep, ignores incidental hover, then wakes in character", () => {
  render(<PetPlayer clips={clips} rules={rules} />);
  tick(187_500);
  expect(picks.settle).toContain(current());
  tick(360_000);
  expect(picks.tired).toContain(current());
  tick(52_500);
  expect(picks.doze).toContain(current());
  fireEvent.pointerOver(button());
  tick(500);
  expect(picks.doze).toContain(current());
  click();
  expect(picks.wake).toContain(current());
  tick(5000);
  expect(picks.doze).not.toContain(current());
});

it("prioritizes work and critical results over typing and ambient workspace events", () => {
  function Player() {
    const mood = usePetReaction("inline", watchActivity);
    return <PetPlayer clips={clips} rules={rules} {...mood} />;
  }
  render(<Player />);
  tick(3000);
  act(()=>reportActivity("typingStarted"));
  expect(picks.typing).toContain(current());
  act(()=>reportActivity("working"));
  expect(picks.working).toContain(current());
  act(()=>reportActivity("typingStopped"));
  act(()=>reportActivity("waitingOnApproval"));
  act(()=>reportActivity("undo"));
  expect(picks.waitingOnApproval).toContain(current());
  act(()=>reportActivity("waitingOnUserInput"));
  const waiting = current();
  for (const kind of ["threadArchived", "threadDeleted", "undo", "longRunning"] as const) {
    act(() => reportActivity(kind));
    expect(current()).toBe(waiting);
  }
  act(()=>reportActivity("idle"));
  act(()=>reportActivity("turnFailed"));
  act(()=>reportActivity("threadArchived"));
  expect(picks.turnFailed).toContain(current());
  act(()=>reportActivity("turnFailed"));
  expect(picks.comfort).toContain(current());
  for (let i=0; i<3; i++) act(()=>reportActivity("turnCompleted"));
  expect(picks.celebrate).toContain(current());
});

it("does not revive disabled gestures or override explicit bindings with variations", () => {
  const config = {...rules, bindings:{stroke:[], hold:[], typing:[], turnCompleted:[], turnFailed:[rules.initial]}};
  const view = render(<PetPlayer clips={clips} rules={config} typing />);
  fireEvent.pointerDown(button(), {button:0});
  tick(700);
  fireEvent.pointerUp(button());
  for (const clientX of [50,10,60]) fireEvent.pointerMove(button(), {clientX});
  expect(current()).toBe(rules.initial);
  view.rerender(<PetPlayer clips={clips} rules={config} reaction={{kind:"turnCompleted",accent:"celebrate"}} />);
  expect(current()).toBe(rules.initial);
  view.rerender(<PetPlayer clips={clips} rules={config} reaction={{kind:"turnFailed",accent:"comfort"}} />);
  expect(current()).toBe(rules.initial);
});

it("returns to work after a local break and drops pending breaks on phase change", () => {
  const show = (phase:"working"|"waitingOnUserInput") => <PetPlayer clips={clips} rules={rules} phase={phase} />;
  const view = render(show("working"));
  tick(570_000);
  expect(picks.longRunning).toContain(current());
  tick(3000);
  expect(picks.working).toContain(current());
  view.rerender(show("waitingOnUserInput"));
  tick(567_000);
  expect(picks.waitingOnUserInput).toContain(current());
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
