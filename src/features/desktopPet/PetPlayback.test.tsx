// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { reportActivity, useExecutionActivity, watchActivity } from "../../plugins/workspaceActivity";
import type { WorkspacePhase } from "@xizhou/plugin-api";
import { curated, groupOf } from "./petCatalog";
import { PetGallery } from "./PetGallery";
import { PetImage } from "./PetImage";
import { PetPlayer } from "./PetPlayer";
import { usePetReaction } from "./usePetReaction";
import { usePetGestures } from "./usePetGestures";
import { performanceTrack, stagedStartLimit } from "./spritePlayback";
import { dog } from "./dogAtlas";
import { usePetCue } from "./usePetCue";
import { replaceLoop } from "./replaceLoop";
import * as spriteApi from "./sprite";
import { pngTiming } from "./spriteTiming";
import { companionPack, encodeSprite, type Sprite } from "./sprite";
import { role } from "./companion";
import { clipLabel, clipTime, defaultRules, parseRules, poolsFor } from "./petRules";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.mocked(invoke).mockReset(); });

const clips = Array.from(curated,(tag,i)=>({tag, name:`custom:${i+1}`, label:tag.split("/")[2]}));
const rules = defaultRules(clips);

it("interprets a burst once, cancels queued taps on approval and never delays dragging", () => {
  vi.useFakeTimers();
  const respond = vi.fn(() => true);
  const drag = vi.fn();
  function Player({ phase }: { phase: WorkspacePhase }) {
    const events = usePetGestures({ phase, automatic:true, hidden:false, relaxed:phase === "idle", canHover:true,
      respond, leave:vi.fn(), drag });
    return <button {...events}>宠物</button>;
  }
  const view = render(<Player phase="idle" />);
  const button = screen.getByRole("button");
  const tap = () => fireEvent.click(button, {detail:1});
  const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  for (let i = 0; i < 3; i++) { tap(); tick(110); }
  expect(respond).not.toHaveBeenCalled();
  tap(); tick(100); tap(); tick(400);
  expect(respond.mock.calls).toEqual([["puzzled"]]);
  tap(); tick(100); tap(); tick(320);
  expect(respond.mock.calls).toEqual([["puzzled"],["repeatedClick"]]);
  tap(); tick(120);
  fireEvent.pointerDown(button,{button:0,buttons:1,screenX:10,screenY:20});
  fireEvent.pointerMove(button,{buttons:1,screenX:40,screenY:20});
  expect(drag).toHaveBeenCalledOnce();
  fireEvent.pointerUp(button); tap(); tick(400);
  fireEvent.pointerDown(button,{button:0}); fireEvent.pointerUp(button); tap();
  view.rerender(<Player phase="waitingOnApproval" />);
  tick(500);
  expect(respond.mock.calls).toEqual([["puzzled"],["repeatedClick"],["drag"]]);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("schedules a short gesture once from a single paced loop", () => {
  const hook = renderHook(() => usePetCue(false, true));
  const track = performanceTrack({ delays: Array(8).fill(80), duration: 640 }, dog.poke, "gesture");
  act(() => hook.result.current.play("hold", "poke"));
  const schedule = vi.fn();
  act(() => hook.result.current.cue!.ready!(track.duration, schedule));
  expect(schedule).toHaveBeenCalledExactlyOnceWith(832 * 3, expect.any(Function));
});

it("preserves a replaced loop's chosen speed through export and reload", async () => {
  const header = new Uint8Array(33);
  new DataView(header.buffer).setUint32(8, 13);
  const canvas = document.createElement("canvas");
  const png = new Blob([header]);
  const tracks = companionPack.clips.map(() => ({ delays: [500, 500], duration: 1000 }));
  tracks[role.work] = { delays: Array(12).fill(80), duration: 800 };
  vi.spyOn(canvas.constructor.prototype, "getContext").mockReturnValue({drawImage: vi.fn()});
  vi.spyOn(spriteApi, "readStrip").mockResolvedValue({close:vi.fn()} as unknown as ImageBitmap);
  vi.spyOn(spriteApi, "validateFrames").mockImplementation(() => {});
  vi.spyOn(spriteApi, "encodeSprite").mockImplementation(async (canvas, tracks) => ({canvas, tracks, columns:8, png}));
  const edited = await replaceLoop({ canvas, png, tracks, columns:8, pack:"white-v1" }, role.work, png);
  const file = spriteApi.spriteFile(edited);
  const stored = pngTiming(new DataView(await file.arrayBuffer()), 6, file);
  expect(stored.pack).toBe("white-v1");
  for (const work of [edited.tracks[role.work], stored.tracks![role.work]]) {
    expect(work.delays).toEqual(Array(8).fill(100));
    expect(performanceTrack(work, role.work, "auto").duration).toBe(800);
  }
});

it("terminates a stuck sprite encoder and releases its bitmap", async () => {
  vi.useFakeTimers();
  const bitmap = { close: vi.fn() };
  const terminate = vi.fn();
  const postMessage = vi.fn();
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
  vi.stubGlobal("Worker", class {
    postMessage = postMessage;
    terminate = terminate;
  });
  const failed = expect(encodeSprite(document.createElement("canvas"), [])).rejects.toThrow("精灵图编码超时");
  await vi.advanceTimersByTimeAsync(15_000);
  await failed;
  expect(postMessage).toHaveBeenCalledWith(bitmap, [bitmap]);
  expect(terminate).toHaveBeenCalledOnce();
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("filters pass-by hover and short thought bursts, but responds to a sustained signal and urgent work", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 3, 2, 14, 0));
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "white-v1",
    tracks: companionPack.clips.map(() => ({ delays: [500, 500], duration: 1000 })) };
  const show = (phase: WorkspacePhase, thinking = false) => <PetPlayer clips={clips} rules={rules} sprite={sprite} phase={phase} thinking={thinking} />;
  const view = render(show("idle"));
  const player = screen.getByRole("button");
  const pose = () => screen.getByRole("img").getAttribute("aria-label");
  const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  fireEvent.pointerOver(player); tick(649);
  expect(pose()).toBe("待机");
  fireEvent.pointerOut(player); tick(600);
  expect(pose()).toBe("待机");
  fireEvent.pointerOver(player); tick(650); fireEvent.pointerOut(player);
  expect(pose()).toBe("等待");
  view.rerender(<PetPlayer clips={clips} rules={rules} sprite={sprite} typing />);
  tick(250);
  view.rerender(show("idle"));
  expect(pose()).toBe("等待");
  view.rerender(show("working"));
  for (let i = 0; i < 3; i++) {
    view.rerender(show("working", true)); tick(430);
    expect(pose()).toBe("工作");
    view.rerender(show("working")); tick(430);
  }
  view.rerender(show("working", true)); tick(520);
  expect(pose()).toBe("思考");
  view.rerender(show("working")); tick(1799);
  expect(pose()).toBe("思考");
  tick(1);
  expect(pose()).toBe("工作");
  view.rerender(show("working", true)); tick(520);
  view.rerender(show("waitingOnApproval"));
  expect(pose()).toBe("探头");
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("does not greet over a request for input received while artwork was loading", () => {
  vi.useFakeTimers();
  const mood = renderHook((ready: boolean) => usePetReaction("inline", watchActivity, ready), { initialProps: false });
  act(() => reportActivity("waitingOnUserInput"));
  mood.rerender(true);
  expect(mood.result.current.phase).toBe("waitingOnUserInput");
  expect(mood.result.current.reaction).toBeNull();
  mood.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("allows a slow staged arrival before timing the actual response without reviving a superseded event", () => {
  vi.useFakeTimers();
  const mood = renderHook(() => usePetReaction("inline", watchActivity));
  act(() => reportActivity("turnCompleted"));
  const event = mood.result.current.reaction!;
  event.selected!("clap", true);
  act(() => vi.advanceTimersByTime(3600));
  expect(mood.result.current.reaction).toBe(event);
  event.ready!(2400);
  act(() => vi.advanceTimersByTime(2399));
  expect(mood.result.current.reaction).toBe(event);
  act(() => vi.advanceTimersByTime(1));
  expect(mood.result.current.reaction).toBeNull();
  act(() => reportActivity("undo"));
  const next = mood.result.current.reaction!;
  next.selected!("wipe", true);
  event.selected!("clap", true);
  act(() => vi.advanceTimersByTime(stagedStartLimit - 1));
  expect(mood.result.current.reaction).toBe(next);
  act(() => vi.advanceTimersByTime(1));
  expect(mood.result.current.reaction).toBeNull();
  mood.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("dispatches white-pack sleep gestures, ignores late sheet requests and keeps work feedback at the desk", async () => {
  vi.useFakeTimers();
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8, pack: "white-v1",
    tracks: companionPack.clips.map(() => ({ delays: [500, 500], duration: 1000 })) };
  let resolve!: (media: {src:string;durationMs:number}) => void;
  vi.mocked(invoke).mockImplementation(() => new Promise(done => { resolve = done; }));
  const show = (phase: WorkspacePhase) => <PetPlayer clips={clips} rules={rules} sprite={sprite} phase={phase} />;
  const view = render(show("idle"));
  const player = screen.getByRole("button");
  const pose = () => screen.getByRole("img").getAttribute("aria-label");
  act(() => vi.advanceTimersByTime(600_000));
  expect(pose()).toBe("睡觉");
  fireEvent.click(player);
  act(() => vi.advanceTimersByTime(320));
  expect(pose()).toBe("睡眼惺忪");
  expect(invoke).toHaveBeenCalledTimes(1);
  view.rerender(show("working"));
  await act(async () => resolve({src:"data:image/gif;base64,AA==",durationMs:10}));
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(pose()).toBe("工作");
  fireEvent.click(player);
  act(() => vi.advanceTimersByTime(320));
  expect(pose()).toBe("探头");
  view.rerender(show("idle"));
  act(() => vi.advanceTimersByTime(600_000));
  for (const clientX of [50,10,60]) fireEvent.pointerMove(player, {clientX});
  expect(pose()).toBe("趴着听");
  view.rerender(show("waitingOnApproval"));
  expect(pose()).toBe("探头");
  view.unmount();
});

it("runs the whole rest approach, wakes on work and expires a short thought without an output event", () => {
  vi.useFakeTimers();
  const sprite: Sprite = { canvas: document.createElement("canvas"), png: new Blob(), columns: 8,
    tracks: companionPack.clips.map(() => ({ delays: [500, 500], duration: 1000 })) };
  function Player() {
    const mood = usePetReaction("inline", watchActivity);
    return <PetPlayer clips={clips} rules={rules} sprite={sprite} {...mood} />;
  }
  const view = render(<Player />);
  const expectRow = (row: number) => expect(view.container.querySelector("canvas")?.getAttribute("aria-label")).toBe(companionPack.clips[row].label);
  act(() => vi.advanceTimersByTime(3000));
  expectRow(role.idle);
  act(() => vi.advanceTimersByTime(597480));
  expectRow(role.stretch);
  act(() => vi.advanceTimersByTime(1260));
  expectRow(role.tired);
  act(() => vi.advanceTimersByTime(1260));
  expectRow(role.sleep);
  act(() => reportActivity("working"));
  expectRow(role.work);
  act(() => reportActivity("considering"));
  expectRow(role.think);
  act(() => vi.advanceTimersByTime(3600));
  expectRow(role.work);
  act(() => vi.advanceTimersByTime(18000));
  expectRow(role.think);
  act(() => reportActivity("waitingOnApproval"));
  expectRow(role.look);
  act(() => reportActivity("idle"));
  view.unmount();
});

it("covers all bundled and optional originals, with a response for every built-in role", () => {
  const bundled = [...curated].sort().map(tag => ({name:tag, tag}));
  const originals = ["sleep", "520", "521", "after-work", "delete", "good", "heart", "jump", "mealtime",
    "morning-drink", "morning-reading", "music-dance", "music", "scroll", "send", "sleepy", "sleepy2",
    "special", "turn on", "undo", "usageOver3Hours"].map(name => ({name}));
  expect(bundled).toHaveLength(73);
  for (const list of [bundled, [...bundled, ...originals]]) {
    const defaults = defaultRules(list);
    for (const role of ["", "小白", "小金毛", "双狗"]) {
      const {pools, idle, byName} = poolsFor(list, {...defaults, role});
      expect(idle.length).toBeGreaterThanOrEqual(2);
      for (const [key, pool] of Object.entries(pools)) {
        expect(pool.length, `${role} ${key}`).toBeGreaterThan(0);
        expect(pool.every(c => !role || groupOf(c)[0] === role)).toBe(true);
      }
      expect(pools.waitingOnApproval.some(c => pools.waitingOnUserInput.includes(c))).toBe(false);
      const used = new Set([...Object.values(pools).flat(), ...idle].map(c => c.name));
      for (const slot of defaults.windows) if (byName.has(slot.clip)) used.add(slot.clip);
      if (!role) expect(used).toEqual(new Set(byName.keys()));
    }
    const {pools} = poolsFor(list, {...defaults, bindings:{drag:[], turnCompleted:[], doze:[]}});
    expect([...pools.drag,...pools.turnCompleted,...pools.doze]).toEqual([]);
  }
});

it("skips retired yellow poses in saved rules without losing other choices", () => {
  const pack = [...curated].map(tag => ({name: tag, tag}));
  const look = "小金毛/倾听/看看_20弹";
  const lounge = "小金毛/待机/翘脚脚_11弹";
  const watch = "小金毛/倾听/盯_20弹";
  const saved = {...defaultRules(pack), role: "小金毛", initial: look, bindings: {hover: [look, watch]},
    windows: [{from: "14:00", to: "15:00", clip: lounge}]};
  const restored = parseRules(JSON.stringify(saved), pack, vi.fn());
  expect(restored).toMatchObject({role: "小金毛", bindings: {hover: [watch]}, windows: []});
  expect(poolsFor(pack, restored).initial.tag).toBe("小金毛/待机/晃脚脚_6弹");
});

it("excludes old duplicate copies from recommendations without breaking explicit references", () => {
  const copy = { ...clips[0], name:"custom:800", duplicate:true };
  const library = [copy, ...clips];
  const {pools, manual} = poolsFor(library, rules);
  expect(Object.values(pools).flat()).not.toContain(copy);
  expect(manual).not.toContain(copy);
  expect(poolsFor(library, {...rules, bindings:{hover:[copy.name]}}).pools.hover).toEqual([copy]);
});

it("times short clips in complete loops, with a fallback and hard ceiling", () => {
  expect([420, 500, 900, 1280, 3280, 0, 15000].map(ms => clipTime(ms))).toEqual([1260, 1500, 1800, 2560, 3280, 3000, 12000]);
});

it("starts short tasks with fresh clips and rotates only while the phase is visible", async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.mocked(invoke).mockImplementation(async (_,args)=>({src:(args as {name:string}).name,durationMs:0}));
  const show = (phase:WorkspacePhase) => <PetPlayer clips={clips} rules={rules} phase={phase} />;
  const view = render(show("idle"));
  const current = () => view.container.querySelector("img")?.getAttribute("src");
  const recent = new Set();
  for (let i=0; i<4; i++) {
    await act(async () => view.rerender(show("working")));
    const first = current();
    expect(first).toBeTruthy();
    recent.add(first);
    view.rerender(show("working"));
    expect(current()).toBe(first);
    await act(async () => view.rerender(show("idle")));
  }
  expect(recent.size).toBe(4);
  for (const [phase, seconds] of [["working",20],["waitingOnUserInput",18]] as const) {
    await act(async () => view.rerender(show(phase)));
    const first = current();
    act(() => vi.advanceTimersByTime(seconds*1000-1));
    expect(current()).toBe(first);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(current()).not.toBe(first);
  }
});

it("expires repeated clicks after complete loops, then resumes the underlying state", async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.mocked(invoke).mockImplementation(async (_,args)=>({src:(args as {name:string}).name,durationMs:700}));
  const list = ["base", "tap-sample", "wow", "busy"].map(name=>({name}));
  const config = {...defaultRules(list),bindings:{repeatedClick:["wow"],working:["busy"]}};
  const show = (phase:WorkspacePhase) => <PetPlayer clips={list} rules={config} phase={phase} />;
  const view = render(show("idle"));
  const button = screen.getByRole("button");
  const image = () => view.container.querySelector("img")!;
  for (const phase of ["idle", "working"] as const) {
    await act(async () => view.rerender(show(phase)));
    await act(async () => { fireEvent.click(button); });
    await act(async () => { fireEvent.click(button); });
    expect(image().getAttribute("src")).toBe("wow");
    fireEvent.load(image());
    act(() => vi.advanceTimersByTime(2099));
    expect(image().getAttribute("src")).toBe("wow");
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(image().getAttribute("src")).toBe(phase === "idle" ? "base" : "busy");
  }
});

it("prefers read-only preview clips without changing existing labels or explicit choices", () => {
  const pack = [...curated].map(tag => ({name:tag, tag}));
  const list = [...pack, {name:"sleep"}, {name:"send"}];
  const defaults = defaultRules(list);
  const {initial, pools} = poolsFor(list,defaults);
  expect(initial.tag).toBeTruthy();
  expect(clipLabel(initial)).not.toContain("/");
  expect(clipLabel({...initial,label:"我的表情"})).toBe("我的表情");
  expect(pools.messageAccepted.every(c=>c.tag)).toBe(true);
  const saved = {...defaults,initial:"sleep",bindings:{messageAccepted:["send"]}};
  const playback = poolsFor(list,parseRules(JSON.stringify(saved),list));
  expect(playback.initial.name).toBe("sleep");
  expect(playback.pools.messageAccepted).toEqual([{name:"send"}]);
});

it("filters every selection path by role and excludes event and unreviewed clips from idle", () => {
  const removed = { name: "custom:999", tag: "小白/待机/摇尾巴_22弹" };
  const list = [...clips, removed];
  for (const [role, count] of Object.entries({小白: 25, 小金毛: 23, 双狗: 25})) {
    expect(clips.filter(c=>groupOf(c)[0]===role)).toHaveLength(count);
    const {initial,pools,idle,manual} = poolsFor(list,{ ...rules, role });
    expect([initial,...Object.values(pools).flat(),...idle,...manual].every(c=>groupOf(c)[0]===role)).toBe(true);
    expect(manual).not.toContain(removed);
    expect(idle.length).toBeGreaterThan(0);
    expect(idle.every(c=>!Object.values(pools).flat().includes(c))).toBe(true);
  }
  const legacy = parseRules(JSON.stringify({...rules,role:undefined,bindings:{hover:"",working:clips[0].name}}),clips);
  expect(legacy.bindings).toEqual({hover:[],working:[clips[0].name]});
  expect(()=>parseRules(JSON.stringify({...rules,bindings:{hover:clips.slice(0,33).map(c=>c.name)}}),clips)).toThrow();
});

it("resumes work after a full clip, supersedes on approval, and replays only the active phase", () => {
  vi.useFakeTimers();
  const work=renderHook((phase: WorkspacePhase)=>useExecutionActivity("id",phase),{initialProps:"working" as WorkspacePhase});
  const mood=renderHook(()=>usePetReaction("inline",watchActivity));
  expect(mood.result.current).toEqual({phase:"working",reaction:null,typing:false,thinking:false});
  act(()=>reportActivity("messageAccepted"));
  const first=mood.result.current.reaction!;
  first.ready?.(4740);
  act(()=>vi.advanceTimersByTime(4739));
  expect(mood.result.current.reaction).toBe(first);
  first.ready?.(4740);
  act(()=>vi.advanceTimersByTime(1));
  expect(mood.result.current).toEqual({phase:"working",reaction:null,typing:false,thinking:false});
  act(()=>reportActivity("messageAccepted"));
  mood.result.current.reaction?.ready?.(1280);
  first.ready?.(9000);
  act(()=>vi.advanceTimersByTime(2560));
  expect(mood.result.current.reaction).toBeNull();
  act(()=>reportActivity("longRunning"));
  work.rerender("waitingOnApproval");
  expect(mood.result.current).toEqual({phase:"waitingOnApproval",reaction:null,typing:false,thinking:false});
  work.rerender("waitingOnUserInput");
  expect(mood.result.current.phase).toBe("waitingOnUserInput");
  work.unmount();
  expect(mood.result.current.phase).toBe("idle");
});

it("waits for the sprite clock, rejects obsolete results and expires feedback if the player disappears", () => {
  vi.useFakeTimers();
  const mood = renderHook(() => usePetReaction("inline", watchActivity));
  const start = () => {
    const end = vi.fn();
    mood.result.current.reaction!.ready!(1880, 1000, end);
    expect(end).toHaveBeenCalledWith(1880, expect.any(Function));
    return end.mock.calls[0][1] as () => void;
  };
  const opening = start();
  act(() => vi.advanceTimersByTime(2100));
  expect(mood.result.current.reaction?.kind).toBe("opening");
  act(() => reportActivity("turnFailed"));
  const failure = start();
  act(opening);
  expect(mood.result.current.reaction?.kind).toBe("turnFailed");
  act(failure);
  expect(mood.result.current.reaction).toBeNull();
  act(() => reportActivity("turnCompleted"));
  start();
  act(() => vi.advanceTimersByTime(3380));
  expect(mood.result.current.reaction).toBeNull();
  mood.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("avoids consecutive repeats across mirrored events, then returns to the running pool", async () => {
  vi.useFakeTimers();
  vi.mocked(invoke).mockImplementation(async (_,args)=>({src:(args as {name:string}).name,durationMs:0}));
  function Player(){
    const mood=usePetReaction("inline",watchActivity);
    return <PetPlayer clips={clips} rules={rules} {...mood} />;
  }
  const view=render(<Player />);
  const image=()=>view.container.querySelector("img")!.getAttribute("src");
  await act(async()=>reportActivity("working"));
  const working=image();
  await act(async()=>reportActivity("messageAccepted"));
  const sent=image();
  expect(sent).not.toBe(working);
  await act(async()=>reportActivity("messageAccepted"));
  expect(image()).not.toBe(sent);
  act(()=>vi.advanceTimersByTime(3001));
  expect(image()).toBe(working);
  await act(async()=>{vi.advanceTimersByTime(60000);});
  expect(image()).not.toBe(working);
  expect(poolsFor(clips,rules).pools.working.map(c=>c.name)).toContain(image());
});

it("keeps the previous action during IPC and times repeated actions only after decoding", async()=>{
  const first=vi.fn(),second=vi.fn(),repeat=vi.fn(),broken=vi.fn();
  let finish!: (v:unknown)=>void;
  vi.mocked(invoke).mockResolvedValueOnce({src:"first.gif",durationMs:750})
    .mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  const image=(name:string,onReady:typeof first)=><PetImage clip={{name}} onBroken={broken} onReady={onReady} />;
  const view=render(image("first",first));
  const img=await screen.findByAltText("");
  fireEvent.load(img);
  expect(first).toHaveBeenCalledWith(750);
  view.rerender(image("second",second));
  expect(view.container.querySelector("img")).toBe(img);
  expect(second).not.toHaveBeenCalled();
  await act(async()=>finish({src:"second.gif",durationMs:4740}));
  expect(second).not.toHaveBeenCalled();
  fireEvent.load(img);
  expect(second).toHaveBeenCalledWith(4740);
  view.rerender(image("second",repeat));
  expect(repeat).toHaveBeenCalledWith(4740);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("paginates a 960-entry library and only loads visible posters, four at a time",async()=>{
  const large=Array.from({length:960},(_,i)=>({name:`fixture:${i}`,label:`条目${i}`}));
  let active=0,peak=0;
  vi.mocked(invoke).mockImplementation(async (cmd,args)=>{
    expect(cmd).toBe("plugin:desktop-pet|clip_media");
    expect(args).toMatchObject({poster:true});
    peak=Math.max(peak,++active);
    await Promise.resolve();
    active--;
    return {src:"preview.gif",durationMs:0};
  });
  render(<PetGallery clips={large} selected={[]} disabled={false} label="表情" choose={vi.fn()} />);
  await waitFor(()=>expect(invoke).toHaveBeenCalledTimes(24));
  expect(peak).toBe(4);
  fireEvent.click(screen.getByLabelText("下一页"));
  await waitFor(()=>expect(invoke).toHaveBeenCalledTimes(48));
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"条目959"}});
  await waitFor(()=>expect(invoke).toHaveBeenCalledTimes(49));
  expect(screen.getByRole("button",{name:"条目959"})).toBeTruthy();
});
