import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen } from "lucide-react";
import { useRef, useState } from "react";
import { errorMessage } from "../../shared/errors";
import type { DefaultProjectDirectory } from "../workspaces/workspaceState";

export interface WorkspaceSettingsProps {
  workspace: DefaultProjectDirectory | null;
  onWorkspaceChange: (directory: DefaultProjectDirectory) => void;
}

export function WorkspacePreferences({ workspace, onWorkspaceChange, disabled }: WorkspaceSettingsProps & { disabled: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const choose = useRef<HTMLButtonElement>(null);
  const root = workspace?.rootPath;

  async function change(reset: boolean) {
    setError("");
    setBusy(true);
    try {
      const path = reset ? null : await open({ directory: true, multiple: false, defaultPath: workspace?.error ? undefined : root, title: "选择普通对话工作目录" });
      if (!reset && !path) return;
      const next = await invoke<DefaultProjectDirectory>("set_default_project_directory", { path });
      onWorkspaceChange(next);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) choose.current?.focus({ preventScroll: true });
      });
    }
  }

  return (
    <section className="preferences-runtime-card" aria-label="普通对话工作目录">
      <header>
        <span><FolderOpen aria-hidden="true" />普通对话工作目录</span>
        <div className="codex-home-actions">
          {(!workspace || workspace.custom) && <button className="secondary-button" disabled={disabled || busy} onClick={() => void change(true)}>恢复默认</button>}
          <button className="secondary-button" disabled={!root || busy || !!workspace?.error} onClick={() => {
            setError("");
            void invoke("reveal_path_in_explorer", { path: root }).catch(reason => setError(errorMessage(reason)));
          }}>打开目录</button>
          <button ref={choose} className="secondary-button" disabled={disabled || busy} onClick={() => void change(false)}>更改位置</button>
        </div>
      </header>
      <strong role="status">{root || "工作目录不可用，请重新选择或恢复默认。"}</strong>
      <p>新建普通对话按日期创建文件夹。已有对话和自选项目不变。</p>
      {(error || workspace?.error) && <small className="codex-home-error" role="alert">{error || workspace?.error}</small>}
    </section>
  );
}
