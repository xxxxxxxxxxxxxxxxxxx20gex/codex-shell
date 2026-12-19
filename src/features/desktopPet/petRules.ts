import type { WorkspaceActivity, WorkspacePhase } from "@xizhou/plugin-api";
import { curated, groupOf, picks } from "./petCatalog";

export type Clip = { name: string; label?: string; tag?: string; duplicate?: boolean; row?: number };
export const petActivities = ["messageAccepted", "turnCompleted", "turnFailed", "turnInterrupted", "newConversation", "threadArchived", "longRunning", "threadDeleted", "undo"] as const satisfies readonly WorkspaceActivity[];
export const phases = ["working", "waitingOnApproval", "waitingOnUserInput", "idle"] as const satisfies readonly WorkspacePhase[];
export type Action = typeof petActivities[number] | Exclude<WorkspacePhase,"idle"> | "opening" | "hover" | "repeatedClick" | "drag" | "doze" | "typing" | "stroke" | "hold" | "wake";
export const actions = {
  opening: ["启用桌宠", "turn on"],
  typing: ["输入消息", "sleep"],
  newConversation: ["新建对话", "heart"],
  messageAccepted: ["发送消息", "send"],
  working: ["执行中", "morning-reading"],
  waitingOnUserInput: ["等待回答", "sleep"],
  waitingOnApproval: ["等待审批", "special"],
  turnCompleted: ["任务完成", "good"],
  turnFailed: ["任务失败", "special"],
  turnInterrupted: ["任务停止", "delete"],
  longRunning: ["连续执行 3 分钟", "morning-drink"],
  threadArchived: ["归档会话", "after-work"],
  threadDeleted: ["删除会话", "delete"],
  undo: ["撤销操作", "scroll"],
  hover: ["鼠标悬停", "jump"],
  stroke: ["来回抚摸", "special"],
  hold: ["长按", "heart"],
  wake: ["睡醒", "turn on"],
  repeatedClick: ["连续点击", "music-dance"],
  drag: ["拖动悬浮窗", "scroll"],
  doze: ["对话空闲 10 分钟", "sleepy2"],
} satisfies Record<Action, [string, string]>;
export const actionKeys = Object.keys(actions) as Action[];
// Original clips that complement the curated pack rather than only replacing missing actions.
const companions: Partial<Record<Action, string[]>> = {
  turnCompleted: ["good", "send", "usageOver3Hours"],
  turnInterrupted: ["delete"],
  hover: ["jump"],
  repeatedClick: ["music-dance"],
  drag: ["scroll"],
  doze: ["undo"],
};

export const maxClipTime = 12_000;
export const dozeDelay = 600_000;
export function clipTime(duration: number, minimum = 1800) {
  if (!duration) return 3000;
  return Math.min(maxClipTime, duration * Math.min(3, Math.ceil(minimum / duration)));
}

type Slot = { from: string; to: string; clip: string };
type Selections = Partial<Record<Action, string[]>>;
export type PetRules = { automatic: boolean; intervalSeconds: number; initial: string; windows: Slot[]; bindings: Selections; scopes: Selections; role: string };
const roles = ["小白", "小金毛", "双狗", "自定义"];

// Older bindings apply globally. Scoped edits leave the other roles on live recommendations.
export function editBinding(rules: PetRules, key: Action, names: string[] | undefined, others: string[]) {
  const { role } = rules;
  const bindings = { ...rules.bindings };
  const scopes = { ...rules.scopes };
  if (!role) {
    if (names) bindings[key] = names;
    else delete bindings[key];
    delete scopes[key];
  } else {
    const prior = scopes[key] ?? (bindings[key] ? roles : []);
    const next = roles.filter(r => r === role ? !!names : prior.includes(r));
    if (next.length) {
      bindings[key] = [...others, ...(names ?? [])];
      scopes[key] = next;
    } else {
      delete bindings[key];
      delete scopes[key];
    }
  }
  return { bindings, scopes };
}

const labels = new Map([
  ["sleep", "摸摸头"], ["jump", "转圈圈"], ["heart", "比心"], ["special", "贴贴"],
  ["usageOver3Hours", "庆祝"], ["scroll", "翻滚"], ["mealtime", "吃饭"], ["turn on", "开场"],
  ["send", "真棒"], ["good", "点赞"], ["delete", "爬行"], ["undo", "晚安"],
  ["morning-reading", "晨读"], ["morning-drink", "喝水"], ["after-work", "下班"],
  ["music", "听歌"], ["music-dance", "跳舞"], ["sleepy", "犯困"], ["sleepy2", "熟睡"],
]);

export function clipLabel({ name, label, tag }: Clip) { return label ?? labels.get(name) ?? tag?.split("/")[2] ?? name; }

// Local-time presets for compatible packs. The first matching slot wins.
const presets = [
  ["05:20", "05:21", "520"], ["05:21", "05:22", "521"],
  ["09:30", "10:10", "mealtime"], ["10:30", "10:40", "morning-reading"],
  ["10:40", "10:50", "morning-drink"], ["12:00", "13:00", "mealtime"],
  ["17:20", "17:21", "520"], ["17:21", "17:22", "521"],
  ["18:00", "19:00", "after-work"], ["19:00", "19:15", "originalMeal"], ["20:00", "21:00", "mealtime"],
  ["23:00", "00:00", "sleepy"], ["00:00", "02:00", "sleepy2"],
];

function defaultClip(clips: Clip[], role = ""): Clip {
  const available = role ? clips.filter(c => groupOf(c)[0] === role) : clips;
  return available.find(c => !c.label && c.tag && picks.calm.includes(c.tag))
    ?? available.find(c => c.name === "sleep") ?? available.find(c => c.tag && picks.rest.includes(c.tag)) ?? available[0];
}

export function defaultRules(clips: Clip[]): PetRules {
  const meals = clips.filter(c => !c.duplicate && c.tag && picks.meal.includes(c.tag));
  let mealIndex = 0;
  return { automatic: true, intervalSeconds: 60, initial: defaultClip(clips).name, role: "",
    bindings: {}, scopes: {},
    windows: presets.flatMap(([from,to,name]) => {
      if (name === "originalMeal" && !meals.length) return [];
      const clip = name === "mealtime" && meals.length ? meals[mealIndex++ % meals.length]
        : clips.find(c => c.name === (name === "originalMeal" ? "mealtime" : name));
      return clip ? [{from,to,clip:clip.name}] : [];
    }) };
}

export function poolsFor(clips: Clip[], rules: PetRules) {
  const matching = clips.filter(c => !rules.role || groupOf(c)[0] === rules.role);
  const available = matching.length ? matching : clips;
  const byName = new Map(available.map(c => [c.name,c]));
  const recommended = available.filter(c => !c.duplicate);
  const pools = {} as Record<Action, Clip[]>;
  for (const key of actionKeys) {
    const saved = rules.bindings[key];
    const scope = rules.scopes[key];
    const pool = saved ? available.filter(c => saved.includes(c.name)) : [];
    if (!saved || scope) {
      const follows = (c: Clip) => !scope?.includes(groupOf(c)[0]);
      const picksForAction = recommended.filter(c => c.tag && picks[key].includes(c.tag) && follows(c));
      const originals = picksForAction.length ? companions[key] ?? [] : [actions[key][1]];
      pool.push(...picksForAction);
      for (const name of originals) {
        const clip = byName.get(name);
        if (clip && follows(clip)) pool.push(clip);
      }
    }
    pools[key] = pool;
  }
  const reserved = new Set(actionKeys.flatMap(key => pools[key]));
  const idle = recommended.filter(c => c.row === undefined && !reserved.has(c) && (c.tag ? picks.rest.includes(c.tag) :
    !!c.label || c.name === "music" || ["待机","爱心","其他"].includes(groupOf(c)[1])));
  const themed = (tags: string[]) => recommended.filter(c => c.tag && tags.includes(c.tag));
  const calm = themed(picks.calm);
  const initial = byName.get(rules.initial) ?? calm[0] ?? idle[0] ?? available[0];
  const manual = recommended.filter(c => !c.tag || curated.has(c.tag) || c === initial || reserved.has(c));
  // A special variation must never override a user's explicit choices, including a disabled action.
  const customized = (key: Action) => !!rules.bindings[key] && (!rules.role || !rules.scopes[key] || rules.scopes[key].includes(rules.role));
  return { pools, idle, initial, calm, themed, customized, manual: manual.length ? manual : available, byName };
}

export function withoutClip(rules: PetRules, id: string, remaining: Clip[]): PetRules {
  const bindings = { ...rules.bindings };
  for (const key of actionKeys) if (bindings[key]) bindings[key] = bindings[key].filter(name => name !== id);
  const role = remaining.some(c => groupOf(c)[0] === rules.role) ? rules.role : "";
  return { ...rules, role, bindings, initial: rules.initial === id ? defaultClip(remaining, role).name : rules.initial,
    windows: rules.windows.filter(slot => slot.clip !== id) };
}

export function isMealPreset(slot: Slot, clip: Clip) {
  return (clip.name === "mealtime" || ((!clip.label || clip.row !== undefined) && clip.tag && picks.meal.includes(clip.tag))) &&
    presets.some(([from,to,name]) => from === slot.from && to === slot.to && (name === "mealtime" || name === "originalMeal"));
}

export function scheduledSlot(rules: PetRules, date: Date, available?: ReadonlyMap<string, Clip>): Slot | undefined {
  if (!rules.automatic) return;
  const now = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return rules.windows.find(({ from, to, clip }) => (!available || available.has(clip)) &&
    (from < to ? from <= now && now < to : now >= from || now < to));
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

export function parseRules(text: string, clips: Clip[], onMissing?: () => void): PetRules {
  if (text.length > 65536) throw new Error("规则内容过长");
  let data: unknown;
  try { data = JSON.parse(text); }
  catch { throw new Error("已保存的桌宠规则无法解析"); }
  const keys = ["automatic", "intervalSeconds", "initial", "windows"];
  if (data && typeof data === "object" && "role" in data) keys.push("role");
  if (data && typeof data === "object" && "scopes" in data) keys.push("scopes");
  if ((!fields(data, keys) && !fields(data, [...keys, "bindings"])) || typeof data.automatic !== "boolean") {
    throw new Error("规则字段不符合桌宠格式");
  }
  const { automatic, intervalSeconds, initial, windows } = data;
  if (typeof intervalSeconds !== "number" || !Number.isInteger(intervalSeconds) || intervalSeconds < 5 || intervalSeconds > 3600) {
    throw new Error("轮播间隔须为 5–3600 秒的整数");
  }
  const byName = new Map(clips.map(c => [c.name, c]));
  function known(name: unknown): name is string {
    if (typeof name !== "string") throw new Error("表情标识无效");
    if (byName.has(name)) return true;
    if (!onMissing) throw new Error("表情不在当前表情包内");
    onMissing();
    return false;
  }
  const rawRole = data.role ?? "";
  if (typeof rawRole !== "string") throw new Error("角色格式无效");
  let role = rawRole;
  if (role && !clips.some(c => groupOf(c)[0] === role)) {
    if (!onMissing) throw new Error("当前角色不可用");
    onMissing();
    role = "";
  }
  const scopes: Selections = {};
  const rawScopes = "scopes" in data ? data.scopes : {};
  if (!rawScopes || typeof rawScopes !== "object" || Array.isArray(rawScopes)) throw new Error("角色范围无效");
  const bindings: PetRules["bindings"] = {};
  if ("bindings" in data) {
    const saved = data.bindings;
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("动作关联格式无效");
    // Missing actions inherit their defaults. Explicitly disabled actions stay disabled.
    for (const key of actionKeys) {
      if (!Object.prototype.hasOwnProperty.call(saved, key)) continue;
      const name = (saved as Record<string, unknown>)[key];
      const names: unknown[] = Array.isArray(name) ? name : name === "" ? [] : [name];
      if (names.length > 32) throw new Error(`${actions[key][0]}最多选择 32 个已有表情`);
      const valid = [...new Set(names.filter(known))];
      if (Object.prototype.hasOwnProperty.call(rawScopes, key)) {
        const scope = (rawScopes as Record<string, unknown>)[key];
        if (!Array.isArray(scope) || !scope.length || scope.length > roles.length || !scope.every(r => roles.includes(r)) ||
          valid.some(id => !scope.includes(groupOf(byName.get(id)!)[0]))) throw new Error("动作角色范围无效");
        scopes[key] = [...new Set(scope)];
      }
      bindings[key] = valid;
    }
  }
  if (!Array.isArray(windows) || windows.length > 24) throw new Error("最多设置 24 个时段");
  const time = (v: unknown): v is string => typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
  const start = known(initial) && (!role || groupOf(byName.get(initial)!)[0] === role) ? initial : defaultClip(clips, role).name;
  return { automatic, intervalSeconds, initial: start, role, bindings, scopes, windows: windows.flatMap((slot, i) => {
    if (!fields(slot, ["from", "to", "clip"]) || !time(slot.from) || !time(slot.to) || slot.from === slot.to) {
      throw new Error(`第 ${i+1} 条规则的时间或表情无效`);
    }
    return known(slot.clip) ? [{ from: slot.from, to: slot.to, clip: slot.clip }] : [];
  }) };
}
