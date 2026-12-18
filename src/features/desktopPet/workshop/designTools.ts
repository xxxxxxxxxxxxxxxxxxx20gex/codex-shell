import type { PluginTool } from "@xizhou/plugin-api";
import { phases } from "../petRules";
import { arrange } from "./edit";
import { fork, maxSteps, start, triggers, validateFlow, type Flow } from "./graph";
import type { Motion } from "./library";

const integer = { type: "integer" }, text = { type: "string" };
const node = {
  type: "object", required: ["id", "kind"], additionalProperties: false,
  properties: {
    id: text, kind: { type: "string", enum: ["start", "play", "wait", "random", "condition", "loop"] },
    next: text, alt: text, event: { type: "string", enum: Object.keys(triggers) }, time: text,
    action: text, speed: integer, repeat: integer, direct: { type: "boolean" }, hold: integer,
    ms: integer, max: integer, chance: integer, phase: { type: "string", enum: [...phases] }, count: integer,
  },
};
const empty = { type: "object", properties: {}, additionalProperties: false };
function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("参数需要是对象");
  return value as Record<string, unknown>;
}

// Work on a private snapshot. The editor commits only the last valid proposal on success.
export function designTools(original: Flow, items: Map<string, Motion>, selected?: string) {
  const catalog = new Map([...items.values()].map((item, i) => [`a${i}`, item]));
  const ids = new Map([...catalog].map(([key, item]) => [item.id, key]));
  let flow = original, preview = false;
  const read = () => JSON.stringify({ name: flow.name, priority: flow.priority, selected,
    steps: flow.steps.map(s => s.kind === "play" ? { ...s, action: ids.get(s.action) ?? "已移除" } : s) },
    (key, value) => key === "x" || key === "y" ? undefined : value);
  function edit(args: unknown) {
    const data = fields(args);
    if (!Array.isArray(data.steps) || data.steps.length > maxSteps) throw Error(`请提交完整链路，最多 ${maxSteps} 个节点`);
    const steps = data.steps.map((raw: unknown) => {
      const s = fields(raw);
      const prev = flow.steps.find(p => p.id === s.id);
      const pos = { id: s.id, x: prev?.x ?? 0, y: prev?.y ?? 0, next: s.next ?? undefined };
      switch (s.kind) {
        case "start": return { ...pos, kind: s.kind, event: s.event ?? start(flow).event, time: s.time ?? start(flow).time };
        case "play": {
          const item = typeof s.action === "string" && catalog.get(s.action);
          if (!item) throw Error("找不到动作，请使用 pet_search_actions 返回的编号");
          const old = prev?.kind === "play" && prev.action === item.id ? prev : undefined;
          return { ...pos, kind: s.kind, action: item.id, speed: s.speed ?? old?.speed ?? 100,
            repeat: s.repeat ?? old?.repeat ?? 1, direct: s.direct ?? old?.direct ?? false, hold: s.hold ?? old?.hold };
        }
        case "wait": return { ...pos, kind: s.kind, ms: s.ms, max: s.max ?? s.ms };
        case "condition": return { ...pos, kind: s.kind, phase: s.phase, alt: s.alt ?? undefined };
        case "random": return { ...pos, kind: s.kind, chance: s.chance, alt: s.alt ?? undefined };
        case "loop": return { ...pos, kind: s.kind, count: s.count, alt: s.alt ?? undefined };
        default: throw Error("未知节点类型");
      }
    });
    const next = { name: data.name ?? flow.name, priority: data.priority ?? flow.priority, enabled: flow.enabled, steps } as Flow;
    validateFlow(next, true);
    const unchanged = next.steps.length === flow.steps.length && next.steps.every(s => {
      const old = flow.steps.find(t => t.id === s.id);
      return old && old.next === s.next && (fork(old) ? old.alt : undefined) === (fork(s) ? s.alt : undefined);
    });
    flow = unchanged ? next : arrange(next);
    return `已校验 ${flow.steps.length} 个节点，回合结束后更新画布。`;
  }
  const tools: PluginTool[] = [
    { name: "pet_read_canvas", description: "读取当前工作流及选中节点", inputSchema: empty, call: read },
    { name: "pet_search_actions", description: "按关键词查询动作，空关键词列出可用动作。返回编号、角色、场景、名称。",
      inputSchema: { type: "object", properties: { query: text, offset: integer }, additionalProperties: false },
      call(args) {
        const { query = "", offset = 0 } = fields(args);
        if (typeof query !== "string" || typeof offset !== "number" || !Number.isInteger(offset) || offset < 0) throw Error("请检查查询和起始位置");
        const matches = [...catalog].filter(([, m]) => `${m.actor} ${m.scene} ${m.label}`.includes(query.trim()));
        return JSON.stringify({ total: matches.length, actions: matches.slice(offset, offset + 120).map(([id,m]) => [id,m.actor,m.scene,m.label.slice(0,64)]) });
      } },
    { name: "pet_edit_canvas", description: "提交当前工作流全部节点，含触发节点。保留未修改节点的 id 和参数，省略末端的 next。",
      inputSchema: { type: "object", additionalProperties: false, required: ["steps"], properties: {
        name: text, priority: integer, steps: { type: "array", items: node, maxItems: maxSteps },
      } }, call: edit },
    { name: "pet_preview", description: "请求回合结束后试播当前工作流", inputSchema: empty,
      call() { validateFlow(flow, true); preview = true; return "已安排试播"; } },
  ];
  const instructions = `你在栖舟桌宠工坊编辑当前工作流。只使用 pet_ 工具，按用户要求实际调用 pet_edit_canvas，不要只提供教程。只在用户要求时调用 pet_preview。不保存、不启用。用一句中文说明结果。
当前画布数据：${read()}。需要动作时先查 pet_search_actions，action 必须用其编号。只修改要求的部分。触发事件：${JSON.stringify(triggers)}。
节点 id 用字母数字下划线，next 指向下一节点。唯一 start 用 event，定时用 time HH:mm。play 用 action，repeat 1-30，speed 25-300 默认100。wait 用 ms 毫秒和可选上限 max。random 用 chance 0-100，condition 用 phase，二者必须有 next、alt 两支。loop 用 count，0为持续，next 为循环体，末端自动回到循环，alt 为结束后。禁止手动连回上游。全部节点必须可达。`;
  return { tools, instructions, result: () => ({ flow, preview }) };
}
