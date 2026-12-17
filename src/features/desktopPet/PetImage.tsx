import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Clip } from "./petRules";

type Media = { src: string; durationMs: number };
const cache = new Map<string, Media>();
const pending = new Map<string, Promise<Media>>();
const waiting = new Set<() => void>();
let active = 0;

export async function gifBlob(name: string) {
  const key = `a:${name}`;
  const { src } = cache.get(key) ?? await request(name, false, key);
  const prefix = "data:image/gif;base64,";
  if (!src.startsWith(prefix)) throw new Error("未能读取 GIF 原图");
  return new Blob([Uint8Array.from(atob(src.slice(prefix.length)), c => c.charCodeAt(0))], { type: "image/gif" });
}

function request(name: string, poster: boolean, key: string) {
  const existing = pending.get(key);
  if (existing) return existing;
  const task = invoke<Media>("plugin:desktop-pet|clip_media", { name, poster }).then(media => {
    cache.set(key, media);
    let budget = 12 * 1024 * 1024;
    for (const value of cache.values()) budget -= value.src.length;
    for (const [id, value] of cache) {
      if (cache.size <= 64 && budget >= 0) break;
      cache.delete(id);
      budget += value.src.length;
    }
    return media;
  }).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

// Limit the poster queue independently so a gallery page cannot delay an action.
export function PetImage({ clip, poster = false, alt = "", onReady, onBroken }: {
  clip: Clip; poster?: boolean; alt?: string; onReady?: (duration: number) => void; onBroken?: () => void;
}) {
  const key = `${poster ? "p" : "a"}:${clip.name}`;
  const [loaded, setLoaded] = useState<{ key: string; media: Media }>();
  const media = loaded?.key === key ? loaded.media : cache.get(key);
  const [decoded, setDecoded] = useState<Media>();
  const [broken, setBroken] = useState("");
  useEffect(() => {
    setBroken("");
    let live = true;
    const start = () => {
      waiting.delete(start);
      const cached = cache.get(key);
      if (cached) { setLoaded({ key, media: cached }); return; }
      if (poster) active++;
      void request(clip.name, poster, key).then(result => {
        if (live) setLoaded({ key, media: result });
      }, () => { if (live) setBroken(key); }).finally(() => {
        if (!poster) return;
        active--;
        while (active < 4 && waiting.size) waiting.values().next().value?.();
      });
    };
    if (poster && active >= 4) waiting.add(start); else start();
    return () => { live = false; waiting.delete(start); };
  }, [clip.name, key, poster]);
  // Repeated events can select an already playing image; the browser won't fire load again.
  useEffect(() => { if (media && decoded === media) onReady?.(media.durationMs); }, [decoded, media, onReady]);
  useEffect(() => { if (broken === key) onBroken?.(); }, [broken, key, onBroken]);
  if (broken === key) return <span className="pet-unavailable">无法播放</span>;
  // Keep the previous frame while the next action crosses IPC, never charge it to the new event.
  const shown = media ?? (!poster && onBroken ? loaded?.media : undefined);
  if (!shown) return <span className="pet-image-slot" aria-busy="true" />;
  return <img src={shown.src} alt={alt} draggable={false} onError={() => {
    if (media) { cache.delete(key); setBroken(key); }
  }} onLoad={() => setDecoded(shown)} />;
}
