import { atDesk, role, roleCount } from "./companion";
import { actorOf, atlasClips, dog } from "./dogAtlas";
import { defaultRules, type Clip, type PetRules } from "./petRules";
import { companionPack, sleepPack, sleepRow, spritePack, whitePack, type Sprite } from "./sprite";
import type { Gesture } from "./usePetGestures";

const clips = [...companionPack.clips, ...atlasClips];
const names = (...rows: number[]) => rows.map(row => clips[row].name);

export function spriteLibrary(count: number, pack?: Sprite["pack"]): { clips: (Clip & {row: number; label: string})[]; rules: PetRules } {
  if (count !== roleCount) return count > sleepRow ? sleepPack : spritePack;
  if (pack === "friends-v1") return friendsPack;
  if (pack === "white-v1") return whitePack;
  return companionPack;
}

// The brief lead-in is played once; the last pose keeps working until the
// next shift. A handoff never implies that the user's task has succeeded.
export const workShifts: ([number] | [number, number])[] = [
  [role.work], [dog.pairWork, dog.write], [dog.record, dog.pairWork], [dog.read, dog.note],
];

// Share the GIF catalog's event pools and meal slots. Only override cues
// that need a staged entrance, an editable base action or a stable loop.
export const friendsPack = { clips, rules: {
  ...defaultRules(clips), initial: clips[role.idle].name,
  bindings: {
    opening: names(role.wave, dog.wave, dog.friends),
    working: names(...new Set(workShifts.flat())),
    waitingOnUserInput: names(role.look, dog.watch, dog.pairRest),
    typing: names(role.wait, dog.watch, dog.pairWork),
    turnCompleted: names(role.cheer, dog.clap, dog.highFive, dog.hooray, dog.applause),
    turnFailed: names(role.sad, dog.why, dog.wonder, dog.hug, dog.question),
    longRunning: names(dog.drink, dog.sip, dog.wipe, dog.support, dog.sleepy),
    doze: names(role.sleep, dog.sleep, dog.blanket, dog.mat, dog.phone, dog.bed, dog.nap),
    wake: names(dog.curious, dog.listening, dog.wake, dog.handshake),
    undo: names(role.sad, dog.question, dog.tumble, dog.wipe),
  },
} };

// A solo doesn't turn into its partner by chance. Bring the pair together
// before passing the leading role to the other dog.
export const day = [
  { rest: role.idle, tired: role.tired, visit: [[dog.ears], [role.stretch, dog.cushion], [role.wait, dog.ears]] },
  { rest: dog.pairRest, tired: dog.sleepyHug, visit: [[dog.pat, dog.rub], [dog.close, dog.cheek], [dog.cheek, dog.pat]] },
  { rest: dog.legs, tired: dog.sleepy, visit: [[dog.ready], [dog.watch], [dog.watch, dog.ready]] },
  { rest: dog.pairRest, tired: dog.sleepyHug, visit: [[dog.reassure, dog.friends], [dog.sleepyHug], [dog.friends, dog.close]] },
];

export function sameCast(options: Clip[], row: number) {
  const matches = options.filter(c => c.row !== undefined && actorOf(c.row) === actorOf(row));
  return matches.length ? matches : options;
}

export function thinkingRow(row: number) {
  if (atDesk(row)) return role.think;
  const actor = actorOf(row);
  return actor === "小黄" ? dog.idea : actor === "双狗" ? dog.pairRest : role.wait;
}

export function friendsGesture(kind: Gesture, row: number, working: boolean, candidates: Clip[]) {
  const actor = actorOf(row);
  if (kind === "drag") return candidates;
  if (working && atDesk(row)) return [clips[role.reply]];
  if (kind === "click") {
    const taps = actor === "小白" ? [role.wave, role.done, dog.friends] :
      actor === "小黄" ? [dog.here, dog.yes, dog.hug] : [dog.handshake, dog.cheek, dog.friends];
    return taps.map(i => clips[i]);
  }
  if (kind === "puzzled") return [clips[actor === "小白" ? role.sad : actor === "小黄" ? dog.tumble : dog.wipe]];
  if ((kind === "hover" || kind === "hold") && actor !== "小黄") {
    return [clips[actor === "小白" ? (kind === "hold" ? dog.question : role.wait) : (kind === "hold" ? dog.poke : dog.cheek)]];
  }
  return sameCast(candidates, row);
}

export const stories = [
  { name: "一起工作", steps: [[role.work, 1500], [role.think, 1100], ...workShifts[1].map(row => [row, 0]), [dog.highFive, 0]] },
  { name: "打个盹", steps: [[role.work, 1000], [role.tired, 0], [role.sleep, 1600], [dog.curious, 0],
    [dog.pairRest, 0], [dog.sleepy, 0], [dog.bed, 0], [dog.wake, 0]] },
  { name: "来贴贴", steps: [[dog.wave, 0], [dog.hug, 0], [dog.rub, 0], [dog.cheek, 1200], [role.wave, 0]] },
];
