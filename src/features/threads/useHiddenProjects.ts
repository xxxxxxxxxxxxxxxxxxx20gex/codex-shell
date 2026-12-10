import { useState } from "react";
import { historyProjectKey } from "./historyGroups";

const LIMIT = 1_000;

function readHidden(key: string) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(value) || value.length > LIMIT || value.some(path => typeof path !== "string" || !path || path.length > 32768)) {
      throw new Error("invalid hidden projects");
    }
    return { paths: [...new Set((value as string[]).map(historyProjectKey))], error: "" };
  } catch {
    return { paths: [] as string[], error: "无法读取隐藏项目，暂时显示全部项目。" };
  }
}

/** Local presentation preference only; never archive threads or touch project files. */
export function useHiddenProjects(scope: string) {
  const key = `codex-shell.hidden-projects:${historyProjectKey(scope)}`;
  const [state, setState] = useState(() => ({ key, ...readHidden(key) }));
  if (state.key !== key) setState({ key, ...readHidden(key) });

  function setHidden(path: string, hidden: boolean) {
    const project = historyProjectKey(path);
    const paths = state.paths.filter(item => item !== project);
    if (hidden) paths.push(project);
    if (paths.length > LIMIT) {
      setState({ ...state, error: "隐藏项目已达上限，请先恢复部分项目。" });
      return false;
    }
    try {
      localStorage.setItem(key, JSON.stringify(paths));
      setState({ key, paths, error: "" });
      return true;
    } catch {
      setState({ ...state, error: "无法保存项目显示设置，请检查本地存储空间或权限。" });
      return false;
    }
  }

  return { paths: state.key === key ? state.paths : [], error: state.key === key ? state.error : "", setHidden };
}
