import { role, roleCount } from "./companion";
import { actorOf, baseSources, dog } from "./dogAtlas";
import { day, friendsGesture, spriteLibrary, thinkingRow, workShifts } from "./dogLife";
import { groupOf, picks } from "./petCatalog";
import { actionKeys, actions, poolsFor, type Clip } from "./petRules";
import type { SpritePack } from "./spriteTiming";

const basics: { label: string; rows: number[] }[] = [
  { label: "日常", rows: [role.idle, role.wait, role.done, role.sad, role.wave] },
  { label: "办公", rows: [role.work, role.think, role.cheer, role.look, role.reply] },
  { label: "休息", rows: [role.stretch, role.tired, role.sleep] },
];

// Index the player's candidates, not the demo scripts or a log of past plays.
export function spriteGuide(count: number, pack?: SpritePack) {
  const { clips, rules } = spriteLibrary(count, pack);
  const { pools, themed, byName } = poolsFor(clips, rules);
  const usage = clips.map(() => new Set<string>());
  const mark = (label: string, options: Clip[]) => {
    for (const clip of options) if (clip.row !== undefined) usage[clip.row].add(label);
  };
  const friends = pack === "friends-v1";
  const companion = count === roleCount;
  for (const key of actionKeys) {
    if (friends && ["hover", "hold", "stroke", "drag", "repeatedClick", "working"].includes(key)) continue;
    if (companion && !pack && ["hold", "stroke", "repeatedClick"].includes(key)) continue;
    mark(actions[key][0], pools[key]);
  }
  if (!pack) usage[role.idle].add("待机");
  if (pack) {
    for (const {rest, visit, tired} of friends ? day : day.slice(0, 1)) {
      for (const row of [rest, ...visit.flat()]) usage[row].add("待机轮换");
      usage[tired].add("入睡前");
      if (!friends) continue;
      for (const key of ["click", "puzzled", "hover", "hold", "stroke", "repeatedClick", "drag"] as const) {
        const special = key === "click" || key === "puzzled";
        mark(special ? key === "click" ? "点击" : "连续多次点击" : actions[key][0],
          friendsGesture(key, rest, false, special ? [] : pools[key]));
      }
    }
  }
  if (friends) {
    for (const row of workShifts.flat()) {
      usage[row].add("工作接力");
      usage[thinkingRow(row)].add("思考");
      mark("工作时点击", friendsGesture("click", row, true, []));
    }
    for (const slot of rules.windows) mark(`${slot.from}–${slot.to}`, [byName.get(slot.clip)!]);
    mark("连续完成", themed(picks.celebrate));
    mark("连续失败", themed(picks.comfort));
  } else if (companion) {
    usage[role.wave].add("点击");
    if (!pack) usage[role.done].add("连点");
    usage[role.think].add("思考");
    usage[role.reply].add("工作时点击");
    usage[role.stretch].add("入睡前");
    usage[role.tired].add("入睡前");
    if (pack) usage[dog.listening].add("睡着时抚摸");
  }
  const categories = [{name: "基础", groups: basics, count}];
  for (const actor of ["小白", "小黄", "双狗"]) {
    const extra = clips.filter(c => c.tag && actorOf(c.row) === actor);
    if (!extra.length) continue;
    const scenes = new Map<string, number[]>();
    for (const clip of extra) {
      const scene = groupOf(clip)[1];
      if (!scenes.has(scene)) scenes.set(scene, []);
      scenes.get(scene)!.push(clip.row);
    }
    categories.push({name: actor, count: extra.length, groups: Array.from(scenes, ([label, rows]) => ({ label, rows }))});
  }
  const sourceCount = pack ? baseSources.length + clips.length - count : 0;
  return { clips, usage, categories, sourceCount };
}
