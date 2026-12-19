import { useState } from "react";
import { useSettingsDialog } from "../../shared/useSettingsDialog";
import { errorMessage } from "../../shared/errors";
import { Check, Activity, Info, Palette, Save, ServerCog, UserRound, Waypoints, X } from "lucide-react";
import { AboutPreferences } from "./AboutPreferences";
import type { WindowsSandboxReadiness } from "../../generated/app-server/v2/WindowsSandboxReadiness";
import type { WindowsSandboxSetupMode } from "../../generated/app-server/v2/WindowsSandboxSetupMode";
import { ProviderChannelsPanel } from "../models/ProviderChannelsPanel";
import type { ChannelSecretChange, PersonalizationSettings, ProviderSettings, ThemePreference } from "../models/types";
import type { RuntimeLogStore } from "../runtime/runtimeLogStore";
import type { RuntimeNoticeStore } from "../runtime/runtimeNoticeStore";
import type { SandboxSetup } from "../runtime/windowsSandbox";
import { DiagnosticsPreferences } from "./DiagnosticsPreferences";
import { RuntimePreferences } from "./RuntimePreferences";
import type { WorkspaceSettingsProps } from "./WorkspacePreferences";
import "./PreferencesPanel.css";

interface Props extends WorkspaceSettingsProps {
  updates: ReturnType<typeof import("./useUpdateNotice").useUpdateNotice>;
  hasQueuedTurns: boolean;
  acquireRuntimeChange: () => () => void;
  settings: PersonalizationSettings;
  providerSettings: ProviderSettings;
  onSaveProviderSettings: (settings: ProviderSettings, requiresRestart?: boolean, secretChange?: ChannelSecretChange) => Promise<void>;
  providerSwitchBlocked?: boolean;
  providerSyncError?: string;
  initialSection?: PreferencesSection;
  codexHome: string;
  codexHomeDisabled: boolean;
  windowsSandboxReadiness: WindowsSandboxReadiness | null;
  noticeStore: RuntimeNoticeStore;
  logStore: RuntimeLogStore;
  sandboxSetup?: SandboxSetup;
  onSetupWindowsSandbox: (mode: WindowsSandboxSetupMode) => Promise<boolean>;
  onChangeHome: (change: import("../runtime/changeStorage").StorageChange) => Promise<void>;
  onClose: () => void;
  onSave: (settings: Omit<PersonalizationSettings, "contentWidth">) => Promise<void>;
}

export type PreferencesSection = "personalization" | "appearance" | "providers" | "runtime" | "diagnostics" | "about";

const themeOptions: Array<{ value: ThemePreference; label: string }> = [
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟随系统" },
];

export function PreferencesPanel({
  updates,
  settings,
  providerSettings,
  onSaveProviderSettings,
  providerSwitchBlocked = false,
  providerSyncError,
  initialSection = "personalization",
  codexHome,
  codexHomeDisabled,
  hasQueuedTurns,
  acquireRuntimeChange,
  windowsSandboxReadiness,
  noticeStore,
  logStore,
  sandboxSetup,
  onSetupWindowsSandbox,
  onChangeHome,
  workspace,
  onWorkspaceChange,
  onClose,
  onSave,
}: Props) {
  const [section, selectSection] = useState<PreferencesSection>(initialSection);
  const [draft, setDraft] = useState({
    theme: settings.theme, uiAnimations: settings.uiAnimations,
    customInstructions: settings.customInstructions, smartTitles: settings.smartTitles,
  });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const close = () => { if (!saving) onClose(); };
  const dialogRef = useSettingsDialog(close);
  const draftPage = section === "personalization" || section === "appearance";

  function setSection(next: PreferencesSection) {
    if (saving || next === section) return;
    setStatus("");
    selectSection(next);
  }

  const saveProvider: Props["onSaveProviderSettings"] = async (...args) => {
    setSaving(true);
    try { await onSaveProviderSettings(...args); }
    finally { setSaving(false); }
  };

  async function save() {
    setSaving(true);
    setStatus("");
    try {
      await onSave({ ...draft, customInstructions: draft.customInstructions.trim() });
      if (dialogRef.current) onClose();
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop preferences-backdrop" onMouseDown={close}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label="设置" tabIndex={-1} className="preferences-modal" onMouseDown={(event) => event.stopPropagation()}>
        <header className="preferences-header">
          <h2>设置</h2>
          <button className="close-button" disabled={saving} onClick={close} aria-label="关闭设置" title="关闭设置"><X aria-hidden="true" /></button>
        </header>
        <div className="preferences-layout" inert={saving}>
          <nav className="preferences-nav" aria-label="设置分类">
            <span className="settings-group-label">偏好</span>
            <button aria-current={section === "personalization" ? "page" : undefined} className={section === "personalization" ? "active" : ""} onClick={() => setSection("personalization")}><UserRound aria-hidden="true" /><span>个性化</span></button>
            <button aria-current={section === "appearance" ? "page" : undefined} className={section === "appearance" ? "active" : ""} onClick={() => setSection("appearance")}><Palette aria-hidden="true" /><span>外观</span></button>
            <span className="settings-group-label">连接与系统</span>
            <button aria-current={section === "providers" ? "page" : undefined} className={section === "providers" ? "active" : ""} onClick={() => setSection("providers")}><Waypoints aria-hidden="true" /><span>模型渠道</span></button>
            <button aria-current={section === "runtime" ? "page" : undefined} className={section === "runtime" ? "active" : ""} onClick={() => setSection("runtime")}><ServerCog aria-hidden="true" /><span>运行环境</span></button>
            <button aria-current={section === "diagnostics" ? "page" : undefined} className={section === "diagnostics" ? "active" : ""} onClick={() => setSection("diagnostics")}><Activity aria-hidden="true" /><span>诊断</span></button>
            <button aria-current={section === "about" ? "page" : undefined} className={section === "about" ? "active" : ""} onClick={() => setSection("about")}><Info aria-hidden="true" /><span>关于</span>{updates.badge && <small className="update-notice">{updates.badge}</small>}</button>
          </nav>
          <div className="preferences-content" key={section}>
            {section === "personalization" && (
              <div className="preferences-section">
                <h3>个性化</h3>
                <label className="preferences-field"><span>自定义提示词</span><textarea value={draft.customInstructions} onChange={(event) => setDraft({ ...draft, customInstructions: event.target.value })} placeholder="例如：回答时优先给出结论，代码改动前先说明风险。" rows={8} /></label>
                <small className="preferences-hint">保存后仅对新对话生效。</small>
                <div className="preferences-toggle-row">
                  <div>智能命名<small className="preferences-hint" id="title-cost">新会话首轮完成后，用首条消息生成标题。最多额外调用一次模型，可能计费。</small></div>
                  <button type="button" role="switch" className="skill-enable-switch" aria-label="智能命名" aria-describedby="title-cost" aria-checked={draft.smartTitles} onClick={() => setDraft({ ...draft, smartTitles: !draft.smartTitles })}><span /></button>
                </div>
              </div>
            )}
            {section === "appearance" && (
              <div className="preferences-section">
                <h3>外观</h3>
                <div className="theme-options" role="radiogroup" aria-label="界面主题">
                  {themeOptions.map(({ value, label }) => (
                    <label key={value} className={`theme-option ${draft.theme === value ? "active" : ""}`}>
                      <input type="radio" name="appearance-theme" checked={draft.theme === value} onChange={() => setDraft({ ...draft, theme: value })} />
                      <span className={`theme-swatch ${value}`} aria-hidden="true">
                        {(value === "system" ? ["light", "dark"] : [value]).map((mode) => (
                          <span key={mode} className={`theme-sample ${mode}`}><i className="theme-mini-window"><i /></i></span>
                        ))}
                      </span>
                      <span><strong>{label}{draft.theme === value && <Check aria-hidden="true" />}</strong></span>
                    </label>
                  ))}
                </div>
                <div className="preferences-toggle-row">
                  <span id="ui-animations-label">界面动画</span>
                  <button type="button" role="switch" className="skill-enable-switch" aria-labelledby="ui-animations-label"
                    aria-checked={draft.uiAnimations} onClick={() => setDraft({ ...draft, uiAnimations: !draft.uiAnimations })}><span /></button>
                </div>
              </div>
            )}
            {section === "providers" && <ProviderChannelsPanel settings={providerSettings} onSave={saveProvider} switchDisabled={providerSwitchBlocked} syncError={providerSyncError} />}
            {section === "runtime" && <RuntimePreferences
              codexHome={codexHome} codexHomeDisabled={codexHomeDisabled} onChangeHome={onChangeHome}
              windowsSandboxReadiness={windowsSandboxReadiness} sandboxSetup={sandboxSetup} onSetupWindowsSandbox={onSetupWindowsSandbox}
              workspace={workspace} onWorkspaceChange={onWorkspaceChange} />}
            {section === "about" && <AboutPreferences updates={updates} onLater={close} acquireRuntimeChange={acquireRuntimeChange}
              blockedReason={sandboxSetup?.pending ? "请等沙箱配置完成后再更新。" : codexHomeDisabled ? "请等任务完成后再更新。" : hasQueuedTurns ? "请先处理待发消息。" : ""} />}
            {section === "diagnostics" && <DiagnosticsPreferences noticeStore={noticeStore} logStore={logStore} />}
          </div>
        </div>
        {draftPage && <footer>
          {status && <div role="alert" className="preferences-save-error">{status}</div>}
          <button className="secondary-button" disabled={saving} onClick={close}>取消</button>
          <button className="primary-button" onClick={() => void save()} disabled={saving}><Save aria-hidden="true" />{saving ? "保存中" : "保存"}</button>
        </footer>}
      </section>
    </div>
  );
}
