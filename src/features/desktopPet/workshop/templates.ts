import { roleCount } from "../companion";
import { spriteFlows } from "./spriteFlows";
import { maxFlows, sequence, type Flow, type Plan } from "./graph";

export function templates(): Plan {
  const work = sequence("陪伴工作", "working", ["sprite:1", "sprite:7"], 3);
  work.steps[0].next = "loop";
  work.steps.push({ id: "loop", kind: "loop", count: 0, next: "n1", x: 208, y: 0 });
  work.steps[1] = { kind: "play", action: "sprite:1", id: "n1", x: 416, y: -76, next: "n2", speed: 100, direct: false, repeat: 8 };
  work.steps[2].x = 624;
  work.steps[2].y = -76;
  const click = sequence("打个招呼", "click", ["sprite:9", "sprite:10"], 7);
  const idle = sequence("自然待机", "idle", ["sprite:11"], 1);
  idle.steps[0].next = "rest";
  idle.steps[1].x = 416;
  idle.steps.push({ kind: "wait", ms: 8000, max: 20000, id: "rest", x: 208, y: 0, next: "n1" });
  return { version: 1, name: "我的桌宠", media: {}, flows: [click, work, idle,
    sequence("完成任务", "turnCompleted", ["sprite:8"], 8), sequence("任务失败", "turnFailed", ["sprite:4"], 10)] };
}

export function initialPlan() {
  const plan = templates();
  for (const pack of ["friends-v1", "white-v1"] as const) {
    plan.flows.push(...spriteFlows(roleCount, pack)!.saved);
  }
  return plan;
}

export function openTemplate(plan: Plan, template: Flow) {
  const index = plan.flows.findIndex(flow => flow.template === template.template);
  if (index >= 0) return { plan, index };
  if (plan.flows.length >= maxFlows) throw Error(`工作流已满（${maxFlows} 条），请先移除一条再添加模板`);
  return { plan: { ...plan, flows: [...plan.flows, template] }, index: plan.flows.length };
}
