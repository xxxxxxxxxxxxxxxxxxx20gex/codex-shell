import type { WorkspaceActivity } from "../../plugins/api";

export type Clip = { name: string; src: string; label?: string };
export const petActivities = ["messageAccepted", "turnCompleted", "longRunning", "threadDeleted", "undo"] as const satisfies readonly WorkspaceActivity[];
type Action = typeof petActivities[number] | "opening" | "hover";
export const actions = {
  opening: ["启用桌宠", "turn on"],
  messageAccepted: ["发送消息", "send"],
  turnCompleted: ["任务完成", "good"],
  longRunning: ["连续执行 3 分钟", "usageOver3Hours"],
  threadDeleted: ["删除会话", "delete"],
  undo: ["撤销操作", "undo"],
  hover: ["鼠标悬停", "jump"],
} satisfies Record<Action, [string, string]>;
export const actionKeys = Object.keys(actions) as Action[];
type Slot = { from: string; to: string; clip: string };
export type PetRules = { automatic: boolean; intervalSeconds: number; initial: string; windows: Slot[]; bindings: Record<Action, string> };

const labels = new Map([
  ["sleep", "小憩"], ["jump", "跳跃"], ["heart", "比心"], ["special", "特别动作"],
  ["usageOver3Hours", "庆祝"], ["scroll", "翻滚"], ["mealtime", "吃饭"], ["turn on", "开场"],
  ["send", "发送"], ["good", "点赞"], ["delete", "删除"], ["undo", "撤销"],
  ["morning-reading", "晨读"], ["morning-drink", "喝水"], ["after-work", "下班"],
  ["music", "听歌"], ["music-dance", "跳舞"], ["sleepy", "犯困"], ["sleepy2", "熟睡"],
]);

export function clipLabel({ name, label }: Clip) { return label ?? labels.get(name) ?? name; }

// Local-time presets for compatible packs. The first matching slot wins.
const presets = [
  ["05:20", "05:21", "520"], ["05:21", "05:22", "521"],
  ["09:30", "10:10", "mealtime"], ["10:30", "10:40", "morning-reading"],
  ["10:40", "10:50", "morning-drink"], ["12:00", "13:00", "mealtime"],
  ["17:20", "17:21", "520"], ["17:21", "17:22", "521"],
  ["18:00", "19:00", "after-work"], ["20:00", "21:00", "mealtime"],
  ["23:00", "00:00", "sleepy"], ["00:00", "02:00", "sleepy2"],
];

export function defaultRules(clips: Clip[]): PetRules {
  const bindings = {} as PetRules["bindings"];
  for (const key of actionKeys) {
    const name = actions[key][1];
    bindings[key] = clips.some(c => c.name === name) ? name : "";
  }
  return { automatic: true, intervalSeconds: 60, initial: (clips.find(clip => clip.name === "sleep") ?? clips[0]).name,
    bindings,
    windows: presets.filter(([, , name]) => clips.some(c => c.name === name)).map(([from, to, clip]) => ({ from, to, clip })) };
}

export function withoutClip(rules: PetRules, id: string, remaining: Clip[]): PetRules {
  const bindings = { ...rules.bindings };
  for (const key of actionKeys) if (bindings[key] === id) bindings[key] = "";
  return { ...rules, bindings, initial: rules.initial === id ? defaultRules(remaining).initial : rules.initial,
    windows: rules.windows.filter(slot => slot.clip !== id) };
}

export function scheduledClip(rules: PetRules, date: Date): string | undefined {
  if (!rules.automatic) return;
  const now = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return rules.windows.find(({ from, to }) => from < to ? from <= now && now < to : now >= from || now < to)?.clip;
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

export function parseRules(text: string, clips: Clip[]): PetRules {
  if (text.length > 16384) throw new Error("规则内容过长");
  let data: unknown;
  try { data = JSON.parse(text); }
  catch { throw new Error("已保存的桌宠规则无法解析"); }
  const keys = ["automatic", "intervalSeconds", "initial", "windows"];
  if ((!fields(data, keys) && !fields(data, [...keys, "bindings"])) || typeof data.automatic !== "boolean") {
    throw new Error("规则字段不符合桌宠格式");
  }
  const { automatic, intervalSeconds, initial, windows } = data;
  if (typeof intervalSeconds !== "number" || !Number.isInteger(intervalSeconds) || intervalSeconds < 5 || intervalSeconds > 3600) {
    throw new Error("轮播间隔须为 5–3600 秒的整数");
  }
  const known = (name: unknown): name is string => clips.some(c => c.name === name);
  if (!known(initial)) throw new Error("默认表情不在当前表情包内");
  const bindings = defaultRules(clips).bindings;
  if ("bindings" in data) {
    const saved = data.bindings;
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("动作关联格式无效");
    // Missing actions inherit their defaults. Explicitly disabled actions stay disabled.
    for (const key of actionKeys) {
      if (!Object.prototype.hasOwnProperty.call(saved, key)) continue;
      const name = (saved as Record<string, unknown>)[key];
      if (name !== "" && !known(name)) throw new Error(`${actions[key][0]}的表情不存在`);
      bindings[key] = name;
    }
  }
  if (!Array.isArray(windows) || windows.length > 24) throw new Error("最多设置 24 个时段");
  const time = (v: unknown): v is string => typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
  return { automatic, intervalSeconds, initial, bindings, windows: windows.map((slot, i) => {
    if (!fields(slot, ["from", "to", "clip"]) || !time(slot.from) || !time(slot.to) || slot.from === slot.to || !known(slot.clip)) {
      throw new Error(`第 ${i+1} 条规则的时间或表情无效`);
    }
    return { from: slot.from, to: slot.to, clip: slot.clip };
  }) };
}
