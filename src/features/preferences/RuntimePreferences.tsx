import { check } from "@tauri-apps/plugin-updater";
import { invoke, Resource } from "@tauri-apps/api/core";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { APP_VERSION } from "../../appVersion";
import type { WindowsSandboxReadiness } from "../../generated/app-server/v2/WindowsSandboxReadiness";
import type { WindowsSandboxSetupMode } from "../../generated/app-server/v2/WindowsSandboxSetupMode";
import { CodexHomeCard } from "../runtime/CodexHomeCard";
import { WorkspacePreferences, type WorkspaceSettingsProps } from "./WorkspacePreferences";
import type { SandboxSetup } from "../runtime/windowsSandbox";
import { errorMessage } from "../../shared/errors";

export interface UpdateGuard {
  hasQueuedTurns: boolean;
  acquireRuntimeChange: () => () => void;
}

interface Props extends WorkspaceSettingsProps, UpdateGuard {
  availableVersion?: string | null;
  onUpdateChecked?: (version: string | null) => void;
  codexHome: string;
  codexHomeDisabled: boolean;
  windowsSandboxReadiness: WindowsSandboxReadiness | null;
  sandboxSetup?: SandboxSetup;
  onSetupWindowsSandbox: (mode: WindowsSandboxSetupMode) => Promise<boolean>;
  onChangeHome: (change: import("../runtime/changeStorage").StorageChange) => Promise<void>;
}

const SANDBOX_LABELS: Record<WindowsSandboxReadiness, string> = {
  ready: "已就绪",
  notConfigured: "未配置",
  updateRequired: "需要更新",
};

export function RuntimePreferences({
  availableVersion,
  onUpdateChecked,
  codexHome,
  codexHomeDisabled,
  hasQueuedTurns,
  acquireRuntimeChange,
  windowsSandboxReadiness,
  sandboxSetup,
  onSetupWindowsSandbox,
  onChangeHome,
  workspace,
  onWorkspaceChange,
}: Props) {
  const [updateError, setUpdateError] = useState("");
  const [updateState, setUpdateState] = useState<"idle" | "checking" | "installing" | "current">("idle");
  const busy = codexHomeDisabled || !!sandboxSetup?.pending;
  const updating = updateState === "checking" || updateState === "installing";
  const storageDisabled = busy || updating;
  const blockedReason = sandboxSetup?.pending ? "沙箱配置完成后即可更新。"
    : codexHomeDisabled ? "任务完成后即可更新。" : hasQueuedTurns ? "请先处理待发消息。" : "";
  const guard = useRef<UpdateGuard["acquireRuntimeChange"] | null>(null);
  useLayoutEffect(() => {
    guard.current = blockedReason ? null : acquireRuntimeChange;
    return () => { guard.current = null; };
  }, [blockedReason, acquireRuntimeChange]);

  async function installLatestUpdate() {
    setUpdateError("");
    setUpdateState("checking");
    let update: Awaited<ReturnType<typeof check>> = null;
    let verified: Resource | undefined;
    try {
      update = await check();
      onUpdateChecked?.(update?.version ?? null);
      if (!update) {
        setUpdateState("current");
        return;
      }
      if (!guard.current) throw new Error("更新已取消，请稍后重试");
      setUpdateState("installing");
      verified = new Resource(await invoke<number>("download_update", { rid: update.rid }));
      // Closing settings or starting work invalidates the install permission.
      if (!guard.current) throw new Error("更新已取消，请稍后重试");
      const release = guard.current();
      try { await invoke("install_update", { rid: verified.rid }); }
      finally { release(); }
      setUpdateState("idle");
    } catch (error) {
      const message = errorMessage(error);
      // Tauri serializes updater errors as strings, including reqwest failures.
      const connectionFailed = /error sending request|\b(?:connection (?:refused|reset|closed)|dns error|failed to lookup address|network is unreachable|network request failed|failed to fetch|timed?\s*out|timeout)\b/i.test(message);
      setUpdateError(connectionFailed
        ? "无法连接 GitHub 更新服务或下载超时，请检查网络。如当前网络无法访问 GitHub，可开启代理/VPN 后重试。"
        : message || "更新检查或安装失败");
      setUpdateState("idle");
    } finally {
      // Windows may have cleared both handles before a failed installer launch.
      const results = await Promise.allSettled([verified?.close(), update?.close()]);
      for (const result of results) {
        if (result.status === "rejected") console.warn("更新资源释放失败", result.reason);
      }
    }
  }

  return (
    <div className="preferences-section preferences-runtime">
      <h3>运行环境</h3>
      <div className="preferences-group">
        <section className="preferences-runtime-card sandbox-preferences-card">
          <header>
            <span><ShieldCheck aria-hidden="true" />Windows Sandbox</span>
            <i data-state={windowsSandboxReadiness ?? "checking"} role="status">{sandboxSetup?.pending ? "配置中" : windowsSandboxReadiness ? SANDBOX_LABELS[windowsSandboxReadiness] : sandboxSetup?.error ? "未确认" : "检查中"}</i>
            {windowsSandboxReadiness && windowsSandboxReadiness !== "ready" && (
              <button className="secondary-button" disabled={sandboxSetup?.pending || updating} onClick={() => void onSetupWindowsSandbox("elevated")}>{sandboxSetup?.pending ? "正在配置…" : sandboxSetup?.error ? "重新配置" : "使用管理员权限配置"}</button>
            )}
          </header>
          {windowsSandboxReadiness !== "ready" && sandboxSetup?.error && (
            <>
              <small className="update-preferences-error" role="alert">{sandboxSetup.error}</small>
              {sandboxSetup.detail && <details><summary>错误详情</summary>{sandboxSetup.detail}</details>}
            </>
          )}
        </section>
        <section className="preferences-runtime-card update-preferences-card">
          <header>
            <span><RefreshCw aria-hidden="true" />栖舟更新</span>
            <i>v{APP_VERSION}</i>
            {availableVersion && <small className="update-notice">新版本 v{availableVersion}</small>}
            <button className="secondary-button" type="button" disabled={!!blockedReason || updating} onClick={() => void installLatestUpdate()}>
              {updateState === "checking" ? "检查中…" : updateState === "installing" ? "下载并安装中…" : updateState === "current" ? "已是最新版本" : "检查并更新"}
            </button>
          </header>
          <p>{blockedReason || "安装更新后，应用会重启。"}</p>
          {updateError && <small className="update-preferences-error" role="alert">{updateError}</small>}
        </section>
      </div>
      <div className="preferences-group">
        <CodexHomeCard path={codexHome} disabled={storageDisabled} onChangeHome={onChangeHome} />
        <WorkspacePreferences workspace={workspace} onWorkspaceChange={onWorkspaceChange} disabled={storageDisabled} />
      </div>
    </div>
  );
}
