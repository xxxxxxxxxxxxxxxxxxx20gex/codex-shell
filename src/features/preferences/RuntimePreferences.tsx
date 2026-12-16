import { check } from "@tauri-apps/plugin-updater";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { APP_VERSION } from "../../appVersion";
import type { WindowsSandboxReadiness } from "../../generated/app-server/v2/WindowsSandboxReadiness";
import type { WindowsSandboxSetupMode } from "../../generated/app-server/v2/WindowsSandboxSetupMode";
import { CodexHomeCard } from "../runtime/CodexHomeCard";
import { WorkspacePreferences, type WorkspaceSettingsProps } from "./WorkspacePreferences";
import type { SandboxSetup } from "../runtime/windowsSandbox";
import { errorMessage } from "../../shared/errors";

interface Props extends WorkspaceSettingsProps {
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
  windowsSandboxReadiness,
  sandboxSetup,
  onSetupWindowsSandbox,
  onChangeHome,
  workspace,
  onWorkspaceChange,
}: Props) {
  const [updateError, setUpdateError] = useState("");
  const [updateState, setUpdateState] = useState<"idle" | "checking" | "installing" | "current">("idle");
  const storageDisabled = codexHomeDisabled || !!sandboxSetup?.pending || updateState === "installing";

  async function installLatestUpdate() {
    setUpdateError("");
    setUpdateState("checking");
    try {
      const update = await check();
      onUpdateChecked?.(update?.version ?? null);
      if (!update) {
        setUpdateState("current");
        return;
      }
      setUpdateState("installing");
      try { await update.downloadAndInstall(); }
      finally { await update.close(); }
    } catch (error) {
      const message = errorMessage(error);
      // Tauri serializes updater errors as strings, including reqwest failures.
      const connectionFailed = /error sending request|\b(?:connection (?:refused|reset|closed)|dns error|failed to lookup address|network is unreachable|network request failed|failed to fetch|timed?\s*out|timeout)\b/i.test(message);
      setUpdateError(connectionFailed
        ? "无法连接 GitHub 更新服务或下载超时，请检查网络。如当前网络无法访问 GitHub，可开启代理/VPN 后重试。"
        : message || "更新检查或安装失败");
      setUpdateState("idle");
    }
  }

  return (
    <div className="preferences-section preferences-runtime">
      <h3>运行环境</h3>
      <section className="preferences-runtime-card sandbox-preferences-card">
        <header>
          <span><ShieldCheck aria-hidden="true" />Windows Sandbox</span>
          <i data-state={windowsSandboxReadiness ?? "checking"} role="status">{sandboxSetup?.pending ? "配置中" : windowsSandboxReadiness ? SANDBOX_LABELS[windowsSandboxReadiness] : sandboxSetup?.error ? "未确认" : "检查中"}</i>
        </header>
        {windowsSandboxReadiness && windowsSandboxReadiness !== "ready" && (
          <button className="secondary-button" disabled={sandboxSetup?.pending} onClick={() => void onSetupWindowsSandbox("elevated")}>{sandboxSetup?.pending ? "正在配置…" : sandboxSetup?.error ? "重新配置" : "使用管理员权限配置"}</button>
        )}
        {windowsSandboxReadiness !== "ready" && sandboxSetup?.error && (
          <>
            <small className="update-preferences-error" role="alert">{sandboxSetup.error}</small>
            {sandboxSetup.detail && <details><summary>错误详情</summary>{sandboxSetup.detail}</details>}
          </>
        )}
      </section>
      <section className="preferences-runtime-card update-preferences-card">
        <header>
          <span><ExternalLink aria-hidden="true" />栖舟更新</span>
          <i>v{APP_VERSION}</i>
        </header>
        <p>安装更新后，应用会重启。</p>
        {availableVersion && <p className="update-notice">新版本 v{availableVersion}</p>}
        <button className="secondary-button" type="button" disabled={updateState === "checking" || updateState === "installing"} onClick={() => void installLatestUpdate()}>
          {updateState === "checking" ? "检查中…" : updateState === "installing" ? "下载并安装中…" : updateState === "current" ? "已是最新版本" : "检查并更新"}
        </button>

        {updateError && <small className="update-preferences-error" role="alert">{updateError}</small>}
      </section>
      <CodexHomeCard path={codexHome} disabled={storageDisabled} onChangeHome={onChangeHome} />
      <WorkspacePreferences workspace={workspace} onWorkspaceChange={onWorkspaceChange} disabled={storageDisabled} />
    </div>
  );
}
