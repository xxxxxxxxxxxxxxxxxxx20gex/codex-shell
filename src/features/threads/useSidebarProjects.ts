import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { historyProjectKey } from "./historyGroups";

const LIMIT = 1_000;
interface Projects { removed: string[]; added: string[] }

function paths(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > LIMIT || value.some(path => typeof path !== "string" || !path.trim() || path.length > 32768)) throw new Error("invalid project paths");
  return [...new Set((value as string[]).map(historyProjectKey))];
}

function readProjects(scope: string): Projects & { error: string } {
  try {
    const saved = localStorage.getItem(`codex-shell.sidebar-projects:${scope}`);
    if (saved !== null) {
      const value = JSON.parse(saved);
      return { removed: paths(value.removed), added: paths(value.added), error: "" };
    }
    // Preserve the previous display preference until the first successful write.
    return { removed: paths(JSON.parse(localStorage.getItem(`codex-shell.hidden-projects:${scope}`) ?? "[]")), added: [], error: "" };
  } catch {
    return { removed: [], added: [], error: "无法读取项目列表，暂时显示全部历史项目。" };
  }
}

/** Sidebar membership only: never archive sessions or modify project files. */
export function useSidebarProjects(home: string) {
  const scope = historyProjectKey(home);
  const [state, setState] = useState(() => ({ scope, ...readProjects(scope) }));
  const [choosing, setChoosing] = useState(false);
  const current = useRef({ scope, alive: true, busy: false, generation: 0 });
  if (current.current.scope !== scope) {
    current.current.scope = scope;
    current.current.generation++;
  }
  useEffect(() => {
    const lifecycle = current.current;
    lifecycle.alive = true;
    return () => { lifecycle.alive = false; lifecycle.generation++; };
  }, []);
  if (state.scope !== scope) setState({ scope, ...readProjects(scope) });

  function save(path: string, remove: boolean) {
    const project = historyProjectKey(path);
    // Read latest persisted membership so an outstanding picker cannot restore stale state.
    const previous = readProjects(scope);
    if (previous.error) { setState({ scope, ...previous }); return false; }
    const removed = previous.removed.filter(item => item !== project);
    const added = previous.added.filter(item => item !== project);
    (remove ? removed : added).push(project);
    if (removed.length > LIMIT || added.length > LIMIT) {
      setState({ scope, ...previous, error: "项目列表已达上限，无法保存此次更改。" });
      return false;
    }
    try {
      localStorage.setItem(`codex-shell.sidebar-projects:${scope}`, JSON.stringify({ removed, added }));
      setState({ scope, removed, added, error: "" });
      return true;
    } catch {
      setState({ scope, ...previous, error: "无法保存项目列表，请检查本地存储空间或权限。" });
      return false;
    }
  }

  async function add() {
    if (current.current.busy) return;
    current.current.busy = true;
    const generation = current.current.generation;
    setChoosing(true);
    try {
      const selected = await open({ directory: true, multiple: false, title: "添加项目" });
      if (current.current.alive && current.current.generation === generation && typeof selected === "string" && selected.trim()) save(selected, false);
    } catch {
      if (current.current.alive && current.current.generation === generation) setState(previous => ({ ...previous, error: "无法打开文件夹选择器，请重试。" }));
    } finally {
      current.current.busy = false;
      if (current.current.alive) setChoosing(false);
    }
  }

  return { removed: state.scope === scope ? state.removed : [], added: state.scope === scope ? state.added : [], error: state.scope === scope ? state.error : "", choosing, add, enroll: (path: string) => save(path, false), remove: (path: string) => save(path, true) };
}
