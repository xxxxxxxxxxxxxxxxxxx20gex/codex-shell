// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { reportActivity, useExecutionActivity, watchActivity } from "../../plugins/workspaceActivity";
import type { WorkspacePhase } from "../../plugins/api";
import { curated, groupOf } from "./petCatalog";
import { PetGallery } from "./PetGallery";
import { PetImage } from "./PetImage";
import { PetPlayer } from "./PetPlayer";
import { usePetReaction } from "./usePetReaction";
import { clipLabel, defaultRules, parseRules, poolsFor } from "./petRules";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.mocked(invoke).mockReset(); });

const clips = Array.from(curated,(tag,i)=>({tag, name:`custom:${i+1}`, label:tag.split("/")[2]}));
const rules = defaultRules(clips);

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
  for (const role of ["小白","小金毛","双狗"]) {
    expect(clips.filter(c=>groupOf(c)[0]===role)).toHaveLength(25);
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
  expect(mood.result.current).toEqual({phase:"working",reaction:null});
  act(()=>reportActivity("messageAccepted"));
  const first=mood.result.current.reaction!;
  first.ready?.(4740);
  act(()=>vi.advanceTimersByTime(4739));
  expect(mood.result.current.reaction).toBe(first);
  first.ready?.(4740);
  act(()=>vi.advanceTimersByTime(1));
  expect(mood.result.current).toEqual({phase:"working",reaction:null});
  act(()=>reportActivity("messageAccepted"));
  mood.result.current.reaction?.ready?.(1280);
  first.ready?.(9000);
  act(()=>vi.advanceTimersByTime(2560));
  expect(mood.result.current.reaction).toBeNull();
  act(()=>reportActivity("longRunning"));
  work.rerender("waitingOnApproval");
  expect(mood.result.current).toEqual({phase:"waitingOnApproval",reaction:null});
  work.rerender("waitingOnUserInput");
  expect(mood.result.current.phase).toBe("waitingOnUserInput");
  work.unmount();
  expect(mood.result.current.phase).toBe("idle");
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
