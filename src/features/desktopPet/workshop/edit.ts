import { fork, start, triggers, validateFlow, type Flow, type Step } from "./graph";
import type { Motion } from "./library";

export type Port = "next" | "alt";
export type Link = { id: string; port: Port };
export const typeNames = { play: "动作", start: "触发", loop: "循环", condition: "条件", random: "随机", wait: "等待" };
export const controls = ["wait", "condition", "random", "loop"] as const;
export function title(step: Step, items: Map<string, Motion>) {
  switch (step.kind) {
    case "start": return step.event === "clock" ? `每天 ${step.time}` : triggers[step.event];
    case "play": return items.get(step.action)?.label ?? "动作已移除";
    case "condition": return `是否${triggers[step.phase]}？`;
    case "loop": return step.count ? `重复 ${step.count} 次` : "持续循环";
    case "random": return `${step.chance}% · ${100 - step.chance}%`;
    case "wait": return `${step.ms / 1000}${step.max === step.ms ? "" : `–${step.max / 1000}`} 秒`;
  }
}
export function ports(step: Step): [Port, string][] {
  if (!fork(step)) return [["next", "下一步"]];
  const labels = step.kind === "condition" ? ["是", "否"] : step.kind === "loop" ? ["重复", "结束后"] : [`${step.chance}%`, `${100 - step.chance}%`];
  return [["next", labels[0]], ["alt", labels[1]]];
}

export function create(value: string, x: number, y: number): Step {
  const pos = { x: Math.round(x), y: Math.round(y), id: crypto.randomUUID() };
  switch (value) {
    case "wait": return { ...pos, kind: value, ms: 1000, max: 1000 };
    case "loop": return { ...pos, kind: value, count: 3 };
    case "random": return { ...pos, kind: value, chance: 50 };
    case "condition": return { ...pos, kind: value, phase: "working" };
    default: return { ...pos, kind: "play", action: value, speed: 100, repeat: 1, direct: false };
  }
}

export function link(flow: Flow, { id, port }: Link, target: string | undefined) {
  const next = { ...flow, steps: flow.steps.map(s => s.id === id ? { ...s, [port]: target } : s) };
  validateFlow(next, false);
  return next;
}

export function insert(flow: Flow, node: Step, edge?: Link) {
  const from = edge && flow.steps.find(s => s.id === edge.id);
  if (!from || !edge) return { ...flow, steps: [...flow.steps, node] };
  const target = edge.port === "next" ? from.next : fork(from) ? from.alt : undefined;
  const shifted = new Set<string>();
  function mark(id?: string) {
    if (!id || shifted.has(id)) return;
    shifted.add(id);
    const s = flow.steps.find(n => n.id === id)!;
    mark(s.next);
    if (fork(s)) mark(s.alt);
  }
  mark(target);
  const steps = flow.steps.map(s => shifted.has(s.id) ? { ...s, x: s.x + 208 } : s);
  steps.push({ ...node, x: from.x + 208, y: from.y + (fork(from) ? edge.port === "alt" ? 76 : -76 : 0), next: target });
  return link({ ...flow, steps }, edge, node.id);
}

export function remove(flow: Flow, node: Step) {
  if (node.kind === "start") return flow;
  const after = fork(node) ? undefined : node.next;
  return { ...flow, steps: flow.steps.filter(s => s !== node).map(s => ({ ...s,
    next: s.next === node.id ? after : s.next, ...(fork(s) && s.alt === node.id ? { alt: after } : {}),
  })) };
}

export function arrange(flow: Flow) {
  const depth = new Map<string, number>();
  function visit(id: string | undefined, level: number) {
    if (!id || (depth.get(id) ?? -1) >= level) return;
    depth.set(id, level);
    const s = flow.steps.find(n => n.id === id)!;
    visit(s.next, level + 1);
    if (fork(s)) visit(s.alt, level + 1);
  }
  visit(start(flow).id, 0);
  const heights = new Map<number, number>();
  return { ...flow, steps: flow.steps.map(s => {
    const x = (depth.get(s.id) ?? 0) * 208;
    const y = heights.get(x) ?? 0;
    heights.set(x, y + 120);
    return { ...s, x, y };
  }) };
}
