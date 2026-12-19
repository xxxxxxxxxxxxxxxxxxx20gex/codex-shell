import { atlasClips } from "../dogAtlas";
import { groupOf } from "../petCatalog";
import { clipLabel, type Clip } from "../petRules";
import { companionPack, columns, spriteLabels, type Sprite } from "../sprite";
import { gifBlob } from "../PetImage";
import { decodeGifs } from "../gifSprite";
import type { Plan } from "./graph";

export type Motion = { id: string; label: string; actor: string; scene: string; clip?: Clip; row?: number; gif?: string; local?: Sprite };
const extras = new Map(atlasClips.map(c => [c.tag, c]));

export function localId(count: number, row: number) {
  return `local:${count}:${row}`;
}

export function library(clips: Clip[], media: Plan["media"], sprite?: Sprite) {
  const items = new Map<string, Motion>();
  for (const clip of clips) {
    const [actor, scene] = groupOf(clip);
    const extra = extras.get(clip.name);
    const id = `gif:${clip.name}`;
    const label = extra?.label ?? (clip.tag && !clip.label ? clipLabel(clip).split("_")[0] : clipLabel(clip));
    items.set(id, { id, clip, actor, scene, row: extra?.row, label });
  }
  for (const { name, row, label } of companionPack.clips) {
    items.set(name, { id: name, label, actor: "小白", scene: "组合", row });
  }
  if (sprite && !sprite.pack) sprite.tracks.forEach((_, row) => {
    const id = localId(sprite.tracks.length, row);
    items.set(id, { id, label: spriteLabels[row], actor: "本地精灵图", scene: "本机", row, local: sprite });
  });
  for (const [id, { label, gif }] of Object.entries(media)) items.set(id, { id, label, actor: "自定义", scene: "随方案", gif });
  return items;
}

export function source(motion: Motion) {
  if (motion.gif) return Promise.resolve(new Blob([Uint8Array.from(atob(motion.gif), c => c.charCodeAt(0))], { type: "image/gif" }));
  return gifBlob(motion.clip!.name);
}

// Keep at most 32 MiB of small decoded sheets. Larger sheets live only while playing.
type Sheet = Pick<Sprite, "canvas" | "tracks" | "columns">;
const cache = new Map<string, Sheet>();
export async function sheet(motion: Motion, signal: AbortSignal): Promise<Sheet> {
  signal.throwIfAborted();
  const old = cache.get(motion.id);
  if (old) return old;
  if (!motion.clip && !motion.gif) {
    const { stageDog } = await import("../whiteDog");
    return stageDog(signal);
  }
  const decoded = await decodeGifs([await source(motion)], signal, [motion.label], true);
  signal.throwIfAborted();
  const sprite = { ...decoded, columns };
  cache.set(motion.id, sprite);
  let remaining = 32 * 1024 * 1024;
  for (const [id, { canvas }] of [...cache].reverse()) {
    const bytes = canvas.width * canvas.height * 4;
    if (bytes > remaining) cache.delete(id);
    else remaining -= bytes;
  }
  return sprite;
}
