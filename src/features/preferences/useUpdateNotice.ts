import { Channel, invoke, isTauri, Resource } from "@tauri-apps/api/core";
import { check } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";
import { APP_VERSION } from "../../appVersion";
import { errorMessage } from "../../shared/errors";

const STORAGE_KEY = "xizhou.update-check";
const INTERVAL = 24 * 60 * 60 * 1000;
type UpdateTask = { rid?: number; cancelled?: boolean };
type Phase = "idle" | "checking" | "current" | "downloading" | "cancelling" | "ready" | "installing";
type Progress = [received: number, total: number | null];

function readCache() {
  let value;
  try { value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"); }
  catch { /* Unavailable or damaged storage must not block startup. */ }
  const valid = value?.appVersion === APP_VERSION && Number.isFinite(value.checkedAt)
    && value.checkedAt > 0 && value.checkedAt <= Date.now();
  return {
    autoCheck: value?.autoCheck !== false,
    autoDownload: value?.autoDownload === true,
    checkedAt: valid ? Number(value.checkedAt) : 0,
    version: valid && typeof value.version === "string" ? String(value.version) : null,
    notes: valid && typeof value.notes === "string" ? String(value.notes) : "",
    date: valid && typeof value.date === "string" ? String(value.date) : "",
  };
}

function updateError(error: unknown) {
  const message = errorMessage(error);
  const network = /error sending request|\b(?:connection (?:refused|reset|closed)|dns error|failed to lookup address|network is unreachable|network request failed|failed to fetch|timed?\s*out|timeout)\b/i.test(message);
  return network
    ? "无法连接 GitHub 更新服务或下载超时，请检查网络。如当前网络无法访问 GitHub，可开启代理/VPN 后重试。"
    : message || "更新失败，请重试。";
}

async function close(resource?: Resource | null) {
  try { await resource?.close(); }
  catch (error) { console.warn("更新资源释放失败", error); }
}

// Progress should only rerender the open About page, not the whole workbench.
function createProgress() {
  let snapshot: Progress = [0, null];
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    report(next: Progress) {
      snapshot = next;
      listeners.forEach(listener => listener());
    },
  };
}

export function useUpdateNotice() {
  const [cache, setCache] = useState(readCache);
  const cacheRef = useRef(cache);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [progress] = useState(createProgress);
  const active = useRef<UpdateTask | null>(null);
  const verified = useRef<Resource | null>(null);

  const record = useCallback((patch: Partial<typeof cache>) => {
    const next = { ...cacheRef.current, ...patch };
    cacheRef.current = next;
    setCache(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, appVersion: APP_VERSION })); }
    catch { /* In-memory preferences and throttling still work for this run. */ }
  }, []);

  const run = useCallback(async (mode: "background" | "manual" | "download") => {
    if (active.current || verified.current) return;
    const previous = cacheRef.current;
    if (mode === "background" && (!previous.autoCheck || document.hidden || Date.now() - previous.checkedAt < INTERVAL)) return;
    const task: UpdateTask = {};
    active.current = task;
    record({ checkedAt: Date.now() });
    setPhase("checking");
    setError("");
    let update: Awaited<ReturnType<typeof check>> = null;
    try {
      update = await check({ timeout: 15_000 });
      if (active.current !== task) return;
      const notes = update?.body?.trim() ?? "";
      record({ version: update?.version ?? null, date: update?.date ?? "",
        notes: notes === "Signed xizhou update" ? "" : notes.slice(0, 4000) });
      if (!update) {
        setPhase("current");
        return;
      }
      const download = mode === "download" ? previous.version === update.version :
        mode === "background" && cacheRef.current.autoCheck && cacheRef.current.autoDownload;
      if (!download) {
        setPhase("idle");
        return;
      }
      task.rid = update.rid;
      progress.report([0, null]);
      setPhase("downloading");
      const onProgress = new Channel<Progress>();
      onProgress.onmessage = value => {
        if (active.current === task && !task.cancelled) progress.report(value);
      };
      const pkg = new Resource(await invoke<number>("download_update", { rid: task.rid, onProgress }));
      if (active.current !== task || task.cancelled) {
        await close(pkg);
        if (active.current === task) setPhase("idle");
        return;
      }
      verified.current = pkg;
      setPhase("ready");
    } catch (reason) {
      if (active.current !== task) return;
      if (!task.cancelled && (mode !== "background" || task.rid !== undefined)) setError(updateError(reason));
      setPhase("idle");
    } finally {
      if (active.current === task) active.current = null;
      await close(update);
    }
  }, [progress, record]);

  async function cancel() {
    const task = active.current;
    if (task?.rid === undefined || task.cancelled) return;
    task.cancelled = true;
    setPhase("cancelling");
    try { await invoke("cancel_update", { rid: task.rid }); }
    catch (reason) {
      if (active.current !== task) return;
      task.cancelled = false;
      setError(updateError(reason));
      setPhase("downloading");
    }
  }

  async function install(acquireRuntimeChange: () => () => void) {
    const pkg = verified.current;
    if (!pkg || active.current) return;
    setError("");
    let release;
    try { release = acquireRuntimeChange(); }
    catch (reason) { setError(updateError(reason)); return; }
    verified.current = null;
    active.current = {};
    setPhase("installing");
    try { await invoke("install_update", { rid: pkg.rid }); }
    catch (reason) { setError(updateError(reason)); }
    finally {
      release();
      active.current = null;
      setPhase("idle");
      await close(pkg);
    }
  }

  useEffect(() => {
    if (!isTauri()) return;
    const tick = () => void run("background");
    const start = window.setTimeout(tick, 20_000);
    const interval = window.setInterval(tick, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [run]);

  useEffect(() => () => {
    const task = active.current;
    active.current = null;
    if (task?.rid !== undefined && !task.cancelled) void invoke("cancel_update", { rid: task.rid }).catch(console.warn);
    void close(verified.current);
    verified.current = null;
  }, []);

  return {
    ...cache, phase, progress, error, run, cancel, install,
    badge: phase === "ready" ? "待更新" : phase === "downloading" ? "下载中" : cache.version ? "新版" : "",
    setAutoCheck: (autoCheck: boolean) => record({ autoCheck }),
    setAutoDownload: (autoDownload: boolean) => record({ autoDownload }),
  };
}
