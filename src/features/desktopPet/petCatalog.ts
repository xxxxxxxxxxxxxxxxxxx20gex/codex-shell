import type { Action, Clip } from "./petRules";
import selections from "./petPicks.json";

// The native build embeds the unique paths from this same list.
export const picks = selections satisfies Record<Action | "rest" | "meal", string[]> & Record<string, string[]>;
export const curated = new Set(Object.values(picks).flat());

const original: Record<string, [string, string]> = {
  sleep: ["双狗", "待机"], special: ["双狗", "爱心"], "520": ["双狗", "爱心"], "521": ["双狗", "爱心"],
  mealtime: ["双狗", "干饭"], "after-work": ["双狗", "跑动"], scroll: ["双狗", "跑动"],
  "turn on": ["小白", "待机"], jump: ["小白", "跑动"], send: ["小白", "开心"], delete: ["小白", "跑动"],
  heart: ["小白", "爱心"], "music-dance": ["小白", "跳舞"], sleepy: ["小白", "睡觉"],
  "morning-reading": ["小白", "待机"], usageOver3Hours: ["小白", "开心"],
  good: ["小金毛", "开心"], "morning-drink": ["小金毛", "待机"], music: ["小金毛", "才艺"],
  sleepy2: ["小金毛", "睡觉"], undo: ["小金毛", "睡觉"],
};

export function groupOf(c: Clip): string[] {
  // Both dogs are visible in these two solo folders.
  if (c.tag === "小白/待机/趴趴_11弹" || c.tag === "小金毛/待机/趴趴_9弹") return ["双狗", "待机"];
  if (c.tag) return c.tag.split("/", 2);
  return Object.prototype.hasOwnProperty.call(original, c.name) ? original[c.name] : ["自定义", "其他"];
}
