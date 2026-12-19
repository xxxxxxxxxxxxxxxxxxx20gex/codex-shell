import { actions, phases } from "../petRules";
import type { WorkspacePhase } from "@xizhou/plugin-api";

export const triggers = {
  ...Object.fromEntries(Object.entries(actions).filter(([key]) => key !== "wake")
    .map(([key, [label]]) => [key, label])) as Record<Exclude<keyof typeof actions, "wake">, string>,
  idle: "待机", click: "单击", puzzled: "连续四击", thinking: "思考中", clock: "每天定时",
};
export type Trigger = keyof typeof triggers;
export type Step = { id: string; x: number; y: number; next?: string } & (
  { kind: "start"; event: Trigger; time: string } |
  { kind: "play"; action: string; repeat: number; speed: number; direct: boolean; hold?: number } |
  { kind: "wait"; ms: number; max: number } |
  { kind: "condition"; phase: WorkspacePhase; alt?: string } |
  { kind: "random"; chance: number; alt?: string } |
  { kind: "loop"; count: number; alt?: string }
);
export type Flow = { name: string; enabled: boolean; priority: number; steps: Step[]; template?: string };
export type Plan = { version: 1; name: string; flows: Flow[]; media: Record<string, { label: string; gif: string }> };
export const maxFlows = 48, maxSteps = 80;
export const fork = (s: Step) => s.kind === "condition" || s.kind === "random" || s.kind === "loop";
export const start = (flow: Flow) => flow.steps.find(s => s.kind === "start")!;
export const critical = (key: Trigger) => key === "waitingOnApproval" || key === "waitingOnUserInput" || key === "turnFailed";

export function sequence(name: string, event: Trigger, ids: string[], priority = 5): Flow {
  const steps: Step[] = [{ kind: "start", id: "s", x: 0, y: 0, event, time: "12:00" }];
  for (const action of ids) {
    const id = `n${steps.length}`;
    steps[steps.length - 1].next = id;
    steps.push({ kind: "play", id, action, repeat: 1, speed: 100, direct: false, x: steps.length * 208, y: 0 });
  }
  return { name, enabled: true, priority, steps };
}

function number(n: unknown, low: number, high: number) {
  return typeof n === "number" && Number.isInteger(n) && low <= n && n <= high;
}
function text(s: unknown, limit: number) { return typeof s === "string" && !!s.trim() && s.length <= limit; }

// Only declarative nodes; no expressions, handler names, URLs or external file references.
function valid(s: Step): boolean {
  if (!s || !text(s.id, 64) || !/^[\w-]+$/.test(s.id) || !number(s.x, -100000, 100000) || !number(s.y, -100000, 100000)) return false;
  if (s.next !== undefined && !text(s.next, 64)) return false;
  if ("alt" in s && (!fork(s) || (s.alt !== undefined && !text(s.alt, 64)))) return false;
  switch (s.kind) {
    case "start": return typeof s.event === "string" && Object.prototype.hasOwnProperty.call(triggers, s.event) && typeof s.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.time);
    case "play": return text(s.action, 512) && number(s.repeat, 1, 30) && number(s.speed, 25, 300) && typeof s.direct === "boolean" && (s.hold === undefined || number(s.hold, 0, 60000));
    case "condition": return phases.includes(s.phase);
    case "random": return number(s.chance, 0, 100);
    case "loop": return number(s.count, 0, 100);
    case "wait": return number(s.ms, 100, 3600000) && number(s.max, s.ms, 3600000);
    default: return false;
  }
}

export function validateFlow(flow: Flow, complete: boolean) {
  if (!flow || !text(flow.name, 32) || (flow.template !== undefined && !text(flow.template, 80)) ||
    !number(flow.priority, 0, 10) || typeof flow.enabled !== "boolean" ||
    !Array.isArray(flow.steps) || flow.steps.length > maxSteps || !flow.steps.every(valid) || flow.steps.filter(s => s.kind === "start").length !== 1)
    throw Error("请检查工作流名称、触发和节点参数");
  const nodes = new Map(flow.steps.map(s => [s.id, s]));
  if (nodes.size !== flow.steps.length) throw Error("节点标识重复");
  const seen = new Set<string>(), path = new Set<string>();
  function visit(id?: string) {
    if (!id) return;
    if (path.has(id)) throw Error("请用循环节点重复播放，不要直接连回上游");
    if (seen.has(id)) return;
    const node = nodes.get(id);
    if (!node) throw Error("连线目标不存在");
    path.add(id);
    visit(node.next);
    if (fork(node)) visit(node.alt);
    path.delete(id);
    seen.add(id);
  }
  visit(start(flow).id);
  if (complete && (seen.size !== nodes.size || !flow.steps.some(s => s.kind === "play"))) throw Error(`「${flow.name}」请连接全部节点，至少添加一个动作`);
  for (const node of flow.steps) {
    visit(node.id);
    if (complete && fork(node) && (!node.next || (node.kind !== "loop" && !node.alt))) throw Error(`「${flow.name}」有未连接的分支`);
  }
}

export function validatePlan(data: unknown, activate = false): asserts data is Plan {
  const plan = data as Plan;
  if (!plan || plan.version !== 1 || !text(plan.name, 32) || !Array.isArray(plan.flows) || plan.flows.length < 1 || plan.flows.length > maxFlows ||
    !plan.media || typeof plan.media !== "object" || Array.isArray(plan.media)) throw Error("不是有效的栖舟桌宠方案");
  for (const flow of plan.flows) validateFlow(flow, activate && flow.enabled);
  if (activate && !plan.flows.some(f => f.enabled)) throw Error("请选择至少一条工作流");
  if (activate) {
    const bound = new Map<string, string>();
    for (const flow of plan.flows) if (flow.enabled) {
      const trigger = start(flow);
      const key = trigger.event === "clock" ? trigger.time : trigger.event;
      const prior = bound.get(key);
      if (prior) throw Error(`「${flow.name}」和「${prior}」触发方式相同，请只勾选一条，或使用随机分支`);
      bound.set(key, flow.name);
    }
  }
  const media = Object.entries(plan.media);
  if (media.length > 1024 || media.some(([id, m]) => !/^asset:[a-f0-9]{64}$/.test(id) || !m || !text(m.label, 256) || !text(m.gif, 2796204) || !/^[A-Za-z0-9+/]+=*$/.test(m.gif))) throw Error("方案内的动作素材无效");
}

// A loop owns its first branch. The end of that branch returns to the loop;
// the second output runs once after all passes. Zero means until interrupted.
export function* execute(flow: Flow, phase: () => WorkspacePhase, random = Math.random) {
  const nodes = new Map(flow.steps.map(s => [s.id, s]));
  const loops: { step: Extract<Step, {kind:"loop"}>; left: number }[] = [];
  let next = start(flow).next;
  let hops = 0;
  while (next || loops.length) {
    if (++hops > maxSteps * 3) throw Error("循环中需要有可播放的动作或等待");
    if (!next) {
      const top = loops[loops.length - 1];
      if (!top.step.count || --top.left > 0) next = top.step.next;
      else next = loops.pop()!.step.alt;
      continue;
    }
    const s: Step = nodes.get(next)!;
    next = s.next;
    switch (s.kind) {
      case "condition": if (phase() !== s.phase) next = s.alt; break;
      case "random": if (random() * 100 >= s.chance) next = s.alt; break;
      case "loop": loops.push({ step: s, left: s.count }); break;
      case "play": hops = 0; yield s; break;
      case "wait": hops = 0; yield { ...s, ms: Math.round(s.ms + random() * (s.max - s.ms)) }; break;
    }
  }
}
