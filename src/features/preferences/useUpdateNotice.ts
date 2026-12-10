import { isTauri } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";
import { APP_VERSION } from "../../appVersion";

const STORAGE_KEY = "xizhou.update-check";
const INTERVAL = 24 * 60 * 60 * 1000;

function readCache(): { checkedAt: number; version: string | null } {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (value?.appVersion === APP_VERSION && Number.isFinite(value.checkedAt) && value.checkedAt > 0 && value.checkedAt <= Date.now()) {
      return { checkedAt: value.checkedAt, version: typeof value.version === "string" ? value.version : null };
    }
  } catch { /* Unavailable or damaged storage must not block startup. */ }
  return { checkedAt: 0, version: null };
}

export function useUpdateNotice() {
  const [cache, setCache] = useState(readCache);
  const cacheRef = useRef(cache);
  const checking = useRef(false);
  const record = useCallback((version: string | null) => {
    const next = { checkedAt: Date.now(), version };
    cacheRef.current = next;
    setCache(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, appVersion: APP_VERSION })); }
    catch { /* The in-memory timestamp still limits checks for this run. */ }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const checkInBackground = async () => {
      if (document.hidden || checking.current || Date.now() - cacheRef.current.checkedAt < INTERVAL) return;
      checking.current = true;
      record(cacheRef.current.version);
      try {
        const update = await check({ timeout: 15_000 });
        try {
          if (!disposed) record(update?.version ?? null);
        } finally {
          await update?.close();
        }
      } catch {
        // Background checks are advisory. Manual checks report actionable errors.
      } finally { checking.current = false; }
    };
    const start = window.setTimeout(() => void checkInBackground(), 20_000);
    const interval = window.setInterval(() => void checkInBackground(), 60 * 60 * 1000);
    const onVisible = () => { if (!document.hidden) void checkInBackground(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      window.clearTimeout(start);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [record]);

  return { availableVersion: cache.version, onUpdateChecked: record };
}
