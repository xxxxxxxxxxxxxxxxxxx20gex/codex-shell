import { ShieldCheck } from "lucide-react";
import type { WindowsSandboxReadiness } from "../../generated/app-server/v2/WindowsSandboxReadiness";
import type { WindowsSandboxSetupMode } from "../../generated/app-server/v2/WindowsSandboxSetupMode";
import { CodexHomeCard } from "../runtime/CodexHomeCard";
import { WorkspacePreferences, type WorkspaceSettingsProps } from "./WorkspacePreferences";
import type { SandboxSetup } from "../runtime/windowsSandbox";

interface Props extends WorkspaceSettingsProps {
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
  codexHome,
  codexHomeDisabled,
  windowsSandboxReadiness,
  sandboxSetup,
  onSetupWindowsSandbox,
  onChangeHome,
  workspace,
  onWorkspaceChange,
}: Props) {
  const storageDisabled = codexHomeDisabled || !!sandboxSetup?.pending;
  return (
    <div className="preferences-section preferences-runtime">
      <h3>运行环境</h3>
      <div className="preferences-group">
        <section className="preferences-runtime-card sandbox-preferences-card">
          <header>
            <span><ShieldCheck aria-hidden="true" />Windows Sandbox</span>
            <i data-state={windowsSandboxReadiness ?? "checking"} role="status">{sandboxSetup?.pending ? "配置中" : windowsSandboxReadiness ? SANDBOX_LABELS[windowsSandboxReadiness] : sandboxSetup?.error ? "未确认" : "检查中"}</i>
            {windowsSandboxReadiness && windowsSandboxReadiness !== "ready" && (
              <button className="secondary-button" disabled={sandboxSetup?.pending} onClick={() => void onSetupWindowsSandbox("elevated")}>{sandboxSetup?.pending ? "正在配置…" : sandboxSetup?.error ? "重新配置" : "使用管理员权限配置"}</button>
            )}
          </header>
          {windowsSandboxReadiness !== "ready" && sandboxSetup?.error && (
            <>
              <small className="update-preferences-error" role="alert">{sandboxSetup.error}</small>
              {sandboxSetup.detail && <details><summary>错误详情</summary>{sandboxSetup.detail}</details>}
            </>
          )}
        </section>
      </div>
      <div className="preferences-group">
        <CodexHomeCard path={codexHome} disabled={storageDisabled} onChangeHome={onChangeHome} />
        <WorkspacePreferences workspace={workspace} onWorkspaceChange={onWorkspaceChange} disabled={storageDisabled} />
      </div>
    </div>
  );
}
