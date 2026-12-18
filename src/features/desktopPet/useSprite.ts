import { useEffect, useRef, useState } from "react";
import { prepareSprite, spriteFile, type Sprite } from "./sprite";

const database = "xizhou.desktop-pet.sprite";
type Saved = { png: Blob; enabled: boolean };

// Commit the image and selection together; other windows only receive a refresh signal.
export function petRecord<T>(key: string, change?: T | null): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("sheets");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("sheets", change === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("sheets");
        const read = change === undefined ? store.get(key) : null;
        if (change) store.put(change, key);
        else if (change === null) store.delete(key);
        tx.oncomplete = () => resolve(read?.result);
        tx.onabort = () => reject(tx.error ?? new Error("精灵图存储失败"));
      } catch (reason) { reject(reason); }
      finally { db.close(); }
    };
  });
}

export function useSprite(view: "off" | "main" | "overlay") {
  // undefined = initial read pending; null = GIF playback was selected or recovered.
  const [selection, setSelection] = useState<{ sprite: Sprite; enabled: boolean } | null>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  // Keep the writer alive through commit and notification if the page closes mid-save.
  const scope = saving ? "main" : view;
  useEffect(() => {
    if (scope === "off") {
      setSelection(undefined);
      setError("");
      setLoading(false);
      return;
    }
    if (!window.indexedDB) { setSelection(null); return; }
    const updates = new BroadcastChannel(database);
    channel.current = updates;
    let revision = 0;
    async function load() {
      const current = ++revision;
      setLoading(true);
      try {
        const data = await petRecord<Saved>("current");
        if (current !== revision) return;
        const selected = data && (data.enabled || scope === "main")
          ? { sprite: await prepareSprite(data.png, "stored"), enabled: data.enabled } : null;
        if (current !== revision) return;
        setSelection(selected);
        setError("");
      } catch (reason) {
        if (current === revision) {
          setSelection(null);
          setError(`无法读取精灵图：${String(reason)}`);
        }
      } finally { if (current === revision) setLoading(false); }
    }
    updates.onmessage = load;
    void load();
    return () => { revision++; updates.close(); channel.current = null; };
  }, [scope]);
  async function save(sprite: Sprite | undefined, active: boolean) {
    if (!channel.current) throw new Error("本机存储不可用");
    setSaving(true);
    try {
      await petRecord<Saved>("current", sprite ? { png: spriteFile(sprite), enabled: active } : null);
      setSelection(sprite ? { sprite, enabled: active } : null);
      setError("");
      channel.current?.postMessage("refresh");
    } finally { setSaving(false); }
  }
  const ready = selection !== undefined;
  return { saved: selection?.sprite, active: selection?.enabled ? selection.sprite : undefined, ready, error, busy: loading || saving, save };
}

export type SpriteStore = ReturnType<typeof useSprite>;
