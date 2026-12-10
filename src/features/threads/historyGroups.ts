import type { Thread } from "../../generated/app-server/v2/Thread";
import { isThreadPinned, orderThreadsByBranch } from "./threadPresentation";

function projectPath(cwd: string) {
  const path = cwd.replace(/^\\\\\?\\UNC\\/i, "//").replace(/^\\\\\?\\/, "").replace(/\\/g, "/");
  return path.replace(/\/+$/, "") || "/";
}

export function historyGroupKey(thread: Thread) {
  if (isThreadPinned(thread)) return "pinned";
  const path = projectPath(thread.cwd);
  return `project:${/^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path}`;
}

/** Group order follows Core's baseline; manual moves only reorder members. */
export function historyGroups(ordered: Thread[], baseline: Thread[]) {
  const groups = new Map<string, { key: string; label: string; path: string; pinned: boolean; threads: Thread[] }>();
  for (const thread of orderThreadsByBranch(baseline)) {
    const key = historyGroupKey(thread);
    if (groups.has(key)) continue;
    const path = projectPath(thread.cwd);
    const pinned = isThreadPinned(thread);
    groups.set(key, { key, path, pinned, label: pinned ? "置顶" : path.split("/").pop() || path, threads: [] });
  }
  for (const thread of ordered) groups.get(historyGroupKey(thread))!.threads.push(thread);
  const result = [...groups.values()];
  const names = new Map<string, number>();
  for (const group of result) if (!group.pinned) names.set(group.label, (names.get(group.label) ?? 0) + 1);
  for (const group of result) if (!group.pinned && names.get(group.label)! > 1) group.label = group.path;
  return result;
}
