import { useEffect, useRef, useState } from "react";
import { prepareSprite, spriteFile, type Sprite } from "./sprite";

const database = "xizhou.desktop-pet.sprite";
type Saved = { png: Blob; enabled: boolean };

// Commit the image and selection together; other windows only receive a refresh signal.
function record(change?: Saved | null): Promise<Saved | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("sheets");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("sheets", change === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("sheets");
        const read = change === undefined ? store.get("current") : null;
        if (change) store.put(change, "current");
        else if (change === null) store.delete("current");
        tx.oncomplete = () => resolve(read?.result);
        tx.onabort = () => reject(tx.error ?? new Error("精灵图存储失败"));
      } catch (reason) { reject(reason); }
      finally { db.close(); }
    };
  });
}

export function useSprite() {
  const [saved, setSaved] = useState<Sprite>();
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (!window.indexedDB) return;
    const updates = new BroadcastChannel(database);
    channel.current = updates;
    let revision = 0;
    async function load() {
      const current = ++revision;
      setBusy(true);
      try {
        const data = await record();
        if (current !== revision) return;
        const sprite = data && await prepareSprite(data.png, "stored");
        if (current !== revision) return;
        setSaved(sprite);
        setEnabled(!!data?.enabled);
        setError("");
      } catch (reason) {
        if (current === revision) setError(`无法读取精灵图：${String(reason)}`);
      } finally { if (current === revision) setBusy(false); }
    }
    updates.onmessage = load;
    void load();
    return () => { revision++; updates.close(); channel.current = null; };
  }, []);
  async function save(sprite: Sprite | undefined, active: boolean) {
    if (!channel.current) throw new Error("本机存储不可用");
    setBusy(true);
    try {
      await record(sprite ? { png: spriteFile(sprite), enabled: active } : null);
      setSaved(sprite);
      setEnabled(active);
      setError("");
      channel.current?.postMessage("refresh");
    } finally { setBusy(false); }
  }
  return { saved, active: enabled ? saved : undefined, error, busy, save };
}

export type SpriteStore = ReturnType<typeof useSprite>;
