// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Mood } from "../usePetReaction";
import { sequence, type Plan } from "./graph";
import { templates } from "./templates";
import { useWorkflow } from "./useWorkflow";

const clips = [{name:"test"}];
let plan: Plan;
vi.mock("./plans", () => ({ watchPlan: (load: (p:Plan) => void) => load(plan) }));
beforeEach(() => {
  plan = templates();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026,11,18,11,59,58));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
function mount() {
  return renderHook(({phase,reaction,typing,thinking,enabled}: Mood & { enabled?:boolean }) =>
    useWorkflow(clips, enabled !== false, {phase, reaction, typing, thinking}), {initialProps:{phase:"working",reaction:null}});
}
const tick = (ms:number) => act(()=>vi.advanceTimersByTime(ms));

it("resolves overlap by priority, lets a gesture interrupt work, then resumes the actual phase", () => {
  plan.flows.push(sequence("低优先级", "hover", ["sprite:0"], 1));
  const {result,rerender} = mount();
  tick(519); expect(result.current.run).toBeUndefined();
  tick(1); expect(result.current.run?.event).toBe("working");
  act(()=> {result.current.trigger("hover");});
  expect(result.current.run?.event).toBe("working");
  act(()=> {result.current.trigger("click");});
  expect(result.current.run?.flow.name).toBe("打个招呼");
  const clicked = result.current.run;
  act(()=> {result.current.trigger("click");});
  expect(result.current.run).toBe(clicked);
  act(()=>result.current.end());
  tick(520); expect(result.current.run?.event).toBe("working");
  rerender({phase:"idle",reaction:{kind:"turnFailed"}});
  act(()=> {result.current.trigger("click");});
  expect(result.current.run?.event).toBe("turnFailed");
  rerender({phase:"waitingOnApproval",reaction:null});
  expect(result.current.run).toBeUndefined();
});

it("keeps the send reaction through the transition to working but stops it for approval", () => {
  plan.flows.push(sequence("发送", "messageAccepted", ["sprite:0"]));
  const {result,rerender} = mount();
  const reaction = {kind:"messageAccepted"} as const;
  rerender({phase:"idle",reaction});
  const sending = result.current.run;
  expect(sending?.event).toBe("messageAccepted");
  rerender({phase:"working",reaction});
  tick(600);
  expect(result.current.run).toBe(sending);
  rerender({phase:"waitingOnApproval",reaction:null});
  expect(result.current.run).toBeUndefined();
});

it("triggers on local time, hides on disable and cancels stale pending activity", () => {
  plan.flows.push(sequence("午餐", "clock", ["gif:test"], 6));
  const {result,rerender,unmount} = mount();
  tick(300); rerender({phase:"idle",reaction:null});
  tick(300); expect(result.current.run).toBeUndefined();
  tick(1400); expect(result.current.run?.event).toBe("clock");
  rerender({phase:"idle",reaction:null,enabled:false});
  expect(result.current.run).toBeUndefined();
  unmount(); expect(vi.getTimerCount()).toBe(0);
});

it("waits for ten continuous idle minutes, stops on input and ignores disabled chains", () => {
  plan.flows = [sequence("打个盹", "doze", ["sprite:1", "sprite:6"])];
  const {result,rerender,unmount} = mount();
  const idle = {phase:"idle",reaction:null} as const;
  rerender(idle);
  tick(599_999);
  expect(result.current.run).toBeUndefined();
  rerender({...idle,typing:true});
  tick(1000);
  expect(result.current.run).toBeUndefined();
  rerender(idle);
  tick(600_000);
  expect(result.current.run?.event).toBe("doze");
  rerender({...idle,typing:true});
  expect(result.current.run).toBeUndefined();
  rerender({...idle, enabled:false});
  tick(600_000);
  expect(result.current.run).toBeUndefined();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
