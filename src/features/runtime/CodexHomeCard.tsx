import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { HardDrive } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../../shared/errors";
import { formatFileSize } from "../workspaces/filePreview";
import type { StorageChange } from "./changeStorage";

interface Usage {
  canClean: boolean;
  path: string;
  defaultPath: string;
  conversations: number;
  attachments: number;
  other: number;
  partial: boolean;
}

interface Props {
  path: string;
  disabled: boolean;
  onChangeHome: (change: StorageChange) => Promise<void>;
}

function size(bytes: number) {
  return bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : formatFileSize(bytes);
}

export function CodexHomeCard({ path, disabled, onChangeHome }: Props) {
  const [usage, setUsage] = useState<Usage>();
  const [scanError, setScanError] = useState("");
  const [error, setError] = useState("");
  const [change, setChange] = useState<StorageChange | null>(null);
  const [changing, setChanging] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const current = path.replace(/^\\\\\?\\/, "") || usage?.path || "";
  const unavailable = disabled || changing || (!current && !scanError);

  useEffect(() => {
    if (changing) return;
    let disposed = false;
    void invoke<Usage>("storage_info").then(info => {
      if (!disposed) { setUsage(info); setScanError(""); }
    }).catch(reason => {
      if (!disposed) { setUsage(undefined); setScanError(errorMessage(reason)); }
    });
    return () => { disposed = true; };
  }, [path, changing]);

  function confirm(next: string | null) {
    setError("");
    setChange({ path: next, migrate: Boolean(next && current), expected: current || null });
    dialog.current?.showModal();
  }

  async function choosePath() {
    setError("");
    try {
      const selected = await open({ directory: true, multiple: false, title: "选择数据目录", defaultPath: current || undefined });
      if (typeof selected === "string") confirm(selected);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  async function apply() {
    if (!change || unavailable) return;
    setChanging(true);
    setError("");
    try {
      await onChangeHome(change);
      setUsage(undefined);
      setScanError("");
      dialog.current?.close();
      setChange(null);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setChanging(false); }
  }

  return (
    <section className="preferences-runtime-card codex-home-card">
      <header>
        <span><HardDrive aria-hidden="true" />数据存储</span>
        {usage && <i>{usage.partial ? "部分统计 " : "共 "}{size(usage.conversations + usage.attachments + usage.other)}</i>}
        <div className="codex-home-actions">
          {usage?.canClean && usage.path === current && <StorageCleanup key={current} path={current} disabled={unavailable} />}
          {(usage ? current !== usage.defaultPath : scanError) && <button className="secondary-button" disabled={unavailable} onClick={() => confirm(null)}>恢复默认</button>}
          <button className="secondary-button" disabled={!current || changing} onClick={() => {
            setError("");
            void invoke("reveal_path_in_explorer", { path: current }).catch(reason => setError(errorMessage(reason)));
          }}>打开目录</button>
          <button className="secondary-button" disabled={unavailable} onClick={() => void choosePath()}>{!current && scanError ? "仅切换目录" : "更改位置"}</button>
        </div>
      </header>
      <strong>{current || (scanError ? "无法读取当前位置" : "正在读取…")}</strong>
      {!scanError && <p className="storage-usage">{usage
        ? <><span>对话 {size(usage.conversations)}</span><span>附件 {size(usage.attachments)}</span><span>技能及其他 {size(usage.other)}</span></>
        : "正在统计…"}</p>}
      {scanError && <small className="codex-home-error">{scanError}</small>}
      {!change && error && <small role="alert" className="codex-home-error">{error}</small>}
      {disabled && <small className="codex-home-note">请等待任务完成后再切换目录。</small>}
      <dialog ref={dialog} className="storage-dialog" aria-labelledby="storage-title" onKeyDown={event => event.stopPropagation()}
        onCancel={event => { if (changing) event.preventDefault(); else { setChange(null); setError(""); } }}>
        {change && <>
          <h3 id="storage-title">{change.path ? "更改存储位置" : "恢复默认位置"}</h3>
          <strong>{change.path || usage?.defaultPath || "%USERPROFILE%\\.codex-shell"}{change.migrate && "\\Xizhou"}</strong>
          {change.path && change.expected && <fieldset disabled={changing}>
            <label><input type="radio" name="storage" checked={change.migrate} onChange={() => setChange({ ...change, migrate: true })} />迁移现有数据（推荐）</label>
            <label><input type="radio" name="storage" checked={!change.migrate} onChange={() => setChange({ ...change, migrate: false })} />仅切换目录</label>
          </fieldset>}
          <p>{change.migrate ? "请选择私有空文件夹。复制并校验对话、附件、技能和配置。默认保留原目录，迁移后可单独清理重复文件。" : "使用目标目录中的数据，不复制或合并。"}</p>
          <p>请先关闭其他栖舟实例。切换后会重启执行核心，沙箱和 MCP 凭据可能需要重新配置。</p>
          {error && <small role="alert" className="codex-home-error">{error}</small>}
          <div className="codex-home-actions">
            <button disabled={changing} className="secondary-button" onClick={() => { dialog.current?.close(); setChange(null); setError(""); }}>取消</button>
            <button disabled={unavailable} className="primary-button" onClick={() => void apply()}>{change.migrate ? changing ? "正在复制并校验…" : "迁移并切换" : changing ? "正在切换…" : "确认切换"}</button>
          </div>
        </>}
      </dialog>
    </section>
  );
}

interface CleanupSummary {
  source: string;
  files: number;
  bytes: number;
  skipped: number;
  failed: number;
  more: boolean;
  confirmation: string | null;
}

function StorageCleanup({ path, disabled }: Pick<Props, "path" | "disabled">) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [summary, setSummary] = useState<CleanupSummary>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);

  async function check(confirmation: string | null) {
    if (busy || disabled) return;
    if (!confirmation) {
      setSummary(undefined);
      setFinished(false);
      dialog.current?.showModal();
    }
    setBusy(true);
    setError("");
    try {
      setSummary(await invoke<CleanupSummary>("cleanup_storage", { expected: path, confirmation }));
      setFinished(Boolean(confirmation));
    } catch (reason) {
      setSummary(undefined);
      setError(errorMessage(reason));
    } finally { setBusy(false); }
  }

  return <>
    <button className="secondary-button danger-button" disabled={disabled || busy} onClick={() => void check(null)}>清理原目录</button>
    <dialog ref={dialog} className="storage-dialog" aria-labelledby="cleanup-title" onKeyDown={event => event.stopPropagation()}
      onCancel={event => { if (busy && summary) event.preventDefault(); }}>
      <h3 id="cleanup-title">清理原目录</h3>
      {summary && <strong>{summary.source}</strong>}
      <div role="status">
        {busy ? <p>{summary ? "正在复核并清理…" : "正在比对两个目录中的文件…"}</p> : summary && <>
          <p>{finished ? `已清理 ${summary.files} 个文件，共 ${size(summary.bytes)}。`
            : summary.confirmation ? `可清理 ${summary.files} 个重复文件，共 ${size(summary.bytes)}。` : "没有可清理的重复文件。"}</p>
          {summary.skipped > 0 && <p>已跳过 {summary.skipped} 个有变化或无法核实的文件。</p>}
          {summary.failed > 0 && <small role="alert" className="codex-home-error">{summary.failed} 个文件删除失败，请检查占用和权限。</small>}
          {summary.more && <p>文件较多，清理后可再次检查剩余文件。</p>}
          {summary.confirmation && <p>请先确认新目录中的历史和图片可用，并关闭其他栖舟实例。仅永久删除原目录中内容相同的会话、归档和粘贴图片，不进回收站。原目录将不再是完整备份。</p>}
        </>}
      </div>
      {error && <small role="alert" className="codex-home-error">{error}</small>}
      <div className="codex-home-actions">
        <button className="secondary-button" disabled={busy && !!summary} onClick={() => dialog.current?.close()}>{summary?.confirmation ? "保留备份" : "关闭"}</button>
        {summary?.confirmation && <button className="secondary-button danger-button" disabled={disabled || busy} onClick={() => void check(summary.confirmation)}>永久清理</button>}
      </div>
    </dialog>
  </>;
}
