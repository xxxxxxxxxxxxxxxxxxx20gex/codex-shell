import type { Thread } from "../../generated/app-server/v2/Thread";
import { isThreadPinned, orderThreadsByBranch } from "./threadPresentation";

function projectPath(cwd: string) {
  const path = cwd.replace(/^\\\\\?\\UNC\\/i, "//").replace(/^\\\\\?\\/, "").replace(/\\/g, "/");
  return path.replace(/\/+$/, "") || "/";
}

export function historyProjectKey(cwd: string) {
  const path = projectPath(cwd);
  return /^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path;
}

export function historyGroupKey(thread: Thread, defaultRoot?: string) {
  if (isThreadPinned(thread)) return "pinned";
  return projectGroupKey(thread.cwd, defaultRoot);
}

function projectGroupKey(cwd: string, defaultRoot?: string) {
  const path = historyProjectKey(cwd);
  if (defaultRoot) {
    const root = historyProjectKey(defaultRoot);
    if (path === root || (path.startsWith(`${root}/`) && /^\d{4}-\d{2}-\d{2}$/.test(path.slice(root.length + 1)))) return "ordinary";
  }
  return `project:${path}`;
}

/** Project order is a sidebar preference; pinned/ordinary slots and Core cwd stay unchanged. */
export function historyGroups(ordered: Thread[], baseline: Thread[], defaultRoot?: string, addedProjects: string[] = [], projectOrder: string[] = []) {
  const groups = new Map<string, { key: string; label: string; path: string; pinned: boolean; threads: Thread[] }>();
  for (const thread of orderThreadsByBranch(baseline)) {
    const key = historyGroupKey(thread, defaultRoot);
    if (groups.has(key)) continue;
    const path = projectPath(thread.cwd);
    const pinned = isThreadPinned(thread);
    groups.set(key, { key, path, pinned, label: pinned ? "置顶" : key === "ordinary" ? "普通对话" : path.split("/").pop() || path, threads: [] });
  }
  for (const thread of ordered) groups.get(historyGroupKey(thread, defaultRoot))!.threads.push(thread);
  for (const path of addedProjects) {
    const key = projectGroupKey(path, defaultRoot);
    if (!groups.has(key) && key !== "ordinary") groups.set(key, { key, path, pinned: false, label: path.split("/").pop() || path, threads: [] });
  }
  const result = [...groups.values()];
  const names = new Map<string, number>();
  for (const group of result) if (!group.pinned) names.set(group.label, (names.get(group.label) ?? 0) + 1);
  for (const group of result) if (!group.pinned && group.key !== "ordinary" && names.get(group.label)! > 1) group.label = group.path;
  const rank = new Map(projectOrder.map((path, index) => [historyProjectKey(path), index]));
  const projects = result.filter(group => group.key.startsWith("project:"));
  projects.sort((a, b) => (rank.get(historyProjectKey(a.path)) ?? Infinity) - (rank.get(historyProjectKey(b.path)) ?? Infinity));
  let index = 0;
  return result.map(group => group.key.startsWith("project:") ? projects[index++] : group);
}
