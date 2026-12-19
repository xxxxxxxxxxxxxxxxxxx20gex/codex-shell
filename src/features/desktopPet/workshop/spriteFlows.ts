import { role, roleCount } from "../companion";
import { dog, linkedPreview } from "../dogAtlas";
import { spriteLibrary, workShifts } from "../dogLife";
import { sleepRow } from "../sprite";
import type { SpritePack } from "../spriteTiming";
import { sequence, type Trigger } from "./graph";
import { legacyChains } from "./legacyChains";
import { localId } from "./library";

type Script = { name: string; event: Trigger; steps: number[][] };
const solo: Script[] = [
  { name: "工作链", event: "working", steps: [[0, 540], [1, 1920], [7, 1200], [1, 1440], [8, 1500], [0, 720]] },
  { name: "休息链", event: "doze", steps: [[0, 500], [11, 1300], [12, 1800], [6, 2240], [0, 900]] },
  { name: "互动链", event: "click", steps: [[1, 1200], [9, 480], [10, 1200], [1, 1300]] },
];
const friends: Script[] = [
  { name: "一起工作", event: "working", steps: [[role.work, 1500], [role.think, 1100], ...workShifts[1].map(row => [row, 0]), [dog.highFive, 0]] },
  { name: "打个盹", event: "doze", steps: [[role.work, 1000], [role.tired, 0], [role.sleep, 1600], [dog.curious, 0],
    [dog.pairRest, 0], [dog.sleepy, 0], [dog.bed, 0], [dog.wake, 0]] },
  { name: "来贴贴", event: "stroke", steps: [[dog.wave, 0], [dog.hug, 0], [dog.rub, 0], [dog.cheek, 1200], [role.wave, 0]] },
];
const classic: Script = { name: "小憩", event: "doze", steps: [[1, 1920], [0, 620], [sleepRow, 2240], [1, 960]] };

export function spriteFlows(count: number, pack?: SpritePack) {
  if (count <= sleepRow) return;
  const group = pack ?? `local-${count}`;
  const { clips } = spriteLibrary(count, pack);
  const { chains, warning } = legacyChains(group, clips);
  function build({ name, event, steps }: Script, legacy = false) {
    const actions = steps.map(([row]) => {
      if (!pack) return localId(count, row);
      const clip = clips[row];
      return "tag" in clip && clip.tag ? `gif:${clip.tag}` : clip.name;
    });
    const flow = sequence(name, event, actions);
    flow.template = `${group}:${legacy ? "saved" : "preset"}:${name}`;
    flow.enabled = false;
    flow.steps.forEach((s, i) => {
      if (s.kind === "play") s.hold = Math.max(pack && !legacy ? 1800 : 0, steps[i - 1][1]);
    });
    return flow;
  }
  const scripts = pack === "friends-v1" ? friends : count === roleCount ? solo : [classic];
  const presets = scripts.map(script => build(script));
  const timeline = scripts.flatMap((s, i) => s.steps.map((step, j) => ({
    step, flow: presets[i], id: presets[i].steps[j + 1].id,
  }))).filter(({step}, i, list) =>
    pack !== "white-v1" || step[0] !== role.idle || list[i - 1]?.step[0] !== role.idle);
  if (pack === "white-v1") presets.push(build({ ...linkedPreview, event: "hold" }));
  const saved = chains.map(chain => build({ ...chain, event: "click" }, true));
  const all = build({ name: "动作连播", event: "click", steps: timeline.map(entry => entry.step) });
  return { presets, saved, all, timeline, warning };
}
