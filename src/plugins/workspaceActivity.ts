import { useEffect } from "react";
import type { Subscribe, WorkspaceActivity } from "./api";

// Only semantic signals leave the workspace. Never forward notification payloads.
const activity = new EventTarget();

export function reportActivity(kind: WorkspaceActivity) {
  activity.dispatchEvent(new Event(kind));
}

export const watchActivity: Subscribe = (kinds, receive) => {
  const stop = [...new Set(kinds)].map(kind => {
    const listener = async () => {
      try { await receive(kind); }
      catch { console.error("插件事件处理失败：", kind); }
    };
    activity.addEventListener(kind, listener);
    return () => activity.removeEventListener(kind, listener);
  });
  return () => stop.forEach(remove => remove());
};

export function useExecutionActivity(executingTurnId: string | null) {
  useEffect(() => {
    if (!executingTurnId) return;
    const timer = window.setTimeout(() => reportActivity("longRunning"), 180_000);
    return () => window.clearTimeout(timer);
  }, [executingTurnId]);
}
