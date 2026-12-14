import { useEffect } from "react";

export type WorkspaceActivity = "messageAccepted" | "turnCompleted" | "longRunning" | "threadDeleted" | "undo";

// Only semantic signals leave the workspace. Never forward notification payloads.
const activity = new EventTarget();

export function reportActivity(kind: WorkspaceActivity) {
  activity.dispatchEvent(new CustomEvent("activity", { detail: kind }));
}

export function watchActivity(receive: (kind: WorkspaceActivity) => void) {
  const listener = (event: Event) => receive((event as CustomEvent<WorkspaceActivity>).detail);
  activity.addEventListener("activity", listener);
  return () => activity.removeEventListener("activity", listener);
}

export function useExecutionActivity(executingTurnId: string | null) {
  useEffect(() => {
    if (!executingTurnId) return;
    const timer = window.setTimeout(() => reportActivity("longRunning"), 180_000);
    return () => window.clearTimeout(timer);
  }, [executingTurnId]);
}
