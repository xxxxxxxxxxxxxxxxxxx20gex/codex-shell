import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, X } from "lucide-react";
import type { ReasoningSummary } from "../../generated/app-server/ReasoningSummary";
import type { Model } from "../../generated/app-server/v2/Model";
import { useSettingsDialog } from "../../shared/useSettingsDialog";
import { errorMessage } from "../../shared/errors";
import { vendorDescriptor } from "./channels";
import type { ModelSettings, ProviderSettings, ServiceTier, Verbosity } from "./types";

interface Props {
  settings: ModelSettings;
  providerSettings: ProviderSettings;
  loadModels: () => Promise<Model[]>;
  onManageChannels: () => void;
  /** 有回合正在执行时禁止切换渠道：切换必然重启执行核心。 */
  switchDisabled?: boolean;
  onClose: () => void;
  onSave: (next: { conversation: ModelSettings; channelId: string; requiresRestart: boolean }) => void | Promise<void>;
}

export function ModelSettingsPanel({
  settings,
  providerSettings,
  loadModels,
  onManageChannels,
  switchDisabled = false,
  onClose,
  onSave,
}: Props) {
  const activeChannelId = providerSettings.activeChannelId ?? providerSettings.channels[0]?.id ?? "";
  const [channelId, setChannelId] = useState(activeChannelId);
  const [draft, setDraft] = useState(settings);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const dialogRef = useSettingsDialog(() => { if (!saving) onClose(); });
  const [catalog, setCatalog] = useState<{ channelId: string; models: Model[]; error?: string }>();

  useEffect(() => {
    // 配置先落盘，内核随后重启。目录校准由保存流程负责，失败时也不从弹窗自动重连。
    if (saving || saveError) return;
    let active = true;
    void loadModels().then((items) => {
      if (active) setCatalog({ channelId: activeChannelId, models: items });
    }).catch((loadError) => {
      if (active) setCatalog({ channelId: activeChannelId, models: [], error: `模型参数目录读取失败：${errorMessage(loadError)}` });
    });
    return () => {
      active = false;
    };
  }, [activeChannelId, loadModels, saving, saveError]);

  // 模型目录属于当前运行的渠道；选择其他渠道时不能拿它的目录冒充。
  const currentCatalog = channelId === activeChannelId && catalog?.channelId === channelId ? catalog : undefined;
  const error = saveError || currentCatalog?.error;
  const requiresRestart = channelId !== activeChannelId || draft.verbosity !== settings.verbosity;
  const restartBlocked = requiresRestart && switchDisabled;
  const restartHint = restartBlocked ? "有任务正在执行，完成后再保存需要重启的配置。"
    : channelId !== activeChannelId && "保存后会重启执行核心，并按新渠道校准模型参数。";
  const selectedModel = currentCatalog?.models.find((model) => model.model === draft.modelId || model.id === draft.modelId);
  const availableServiceTiers = useMemo(
    () => selectedModel?.serviceTiers.filter((tier) => tier.id === "priority" || tier.id === "flex") ?? [],
    [selectedModel],
  );

  async function save() {
    const normalizedDraft: ModelSettings = {
      ...draft,
      modelId: draft.modelId.trim(),
      serviceTier: !selectedModel || draft.serviceTier === "default" || availableServiceTiers.some((tier) => tier.id === draft.serviceTier)
        ? draft.serviceTier
        : "default",
    };
    setSaveError("");
    setSaving(true);
    try {
      await onSave({ conversation: normalizedDraft, channelId, requiresRestart });
    } catch (error) { setSaveError(errorMessage(error)); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => { if (!saving) onClose(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="model-settings-title" tabIndex={-1} className="settings-modal" onMouseDown={(event) => event.stopPropagation()}>
        <header><div><h2 id="model-settings-title">网关与自定义模型</h2></div><button className="close-button" disabled={saving} onClick={onClose} aria-label="关闭高级设置" title="关闭高级设置"><X aria-hidden="true" /></button></header>
        <div className="settings-body" inert={saving}>
          <section className="model-settings-group"><h3>模型连接</h3>
          <div className="field">
            <div className="channel-picker-header"><span>渠道</span><button className="channel-picker-manage secondary-button" onClick={onManageChannels} title="前往设置管理渠道">管理渠道<ArrowRight aria-hidden="true" /></button></div>
            <div className="channel-picker" role="group" aria-label="渠道选择">
              {providerSettings.channels.length === 0 && <small>尚未配置渠道，请先在设置中新增。</small>}
              {providerSettings.channels.map((item) => (
                <button
                  key={item.id}
                  className={item.id === channelId ? "active" : ""}
                  aria-pressed={item.id === channelId}
                  disabled={switchDisabled && item.id !== channelId}
                  title={switchDisabled && item.id !== channelId ? "有回合正在执行，完成或中断后再切换渠道" : item.name}
                  onClick={() => { setChannelId(item.id); setDraft(item.conversation); }}
                >
                  <Check aria-hidden="true" />
                  <strong>{item.name}</strong>
                  <small>{vendorDescriptor(item.vendor).label}</small>
                </button>
              ))}
            </div>
          </div>
          <label className="field"><span>自定义模型 ID</span><input value={draft.modelId} onChange={(event) => setDraft({ ...draft, modelId: event.target.value })} placeholder="留空则使用该渠道目录的默认模型" /></label>
          </section>
          <section className="model-settings-group"><h3>回答偏好</h3>
          <div className="field"><span>推理摘要</span><div className="segmented five"><button aria-pressed={draft.reasoningSummary === null} className={draft.reasoningSummary === null ? "active" : ""} onClick={() => setDraft({ ...draft, reasoningSummary: null })}>默认</button>{(["auto", "concise", "detailed", "none"] as ReasoningSummary[]).map((summary) => <button key={summary} aria-pressed={draft.reasoningSummary === summary} className={draft.reasoningSummary === summary ? "active" : ""} onClick={() => setDraft({ ...draft, reasoningSummary: summary })}>{summary === "auto" ? "自动" : summary === "concise" ? "简洁" : summary === "detailed" ? "详细" : "关闭"}</button>)}</div></div>
          <div className="field"><span>回答冗余度</span><div className="segmented four"><button aria-pressed={draft.verbosity === null} className={draft.verbosity === null ? "active" : ""} onClick={() => setDraft({ ...draft, verbosity: null })}>默认</button>{(["low", "medium", "high"] as Verbosity[]).map((verbosity) => <button key={verbosity} aria-pressed={draft.verbosity === verbosity} className={draft.verbosity === verbosity ? "active" : ""} onClick={() => setDraft({ ...draft, verbosity })}>{verbosity === "low" ? "简洁" : verbosity === "medium" ? "适中" : "详细"}</button>)}</div></div>
          {(availableServiceTiers.length > 0 || draft.serviceTier !== "default") && <div className="field"><span>服务层级</span><div className="segmented tier-options"><button aria-pressed={draft.serviceTier === "default"} className={draft.serviceTier === "default" ? "active" : ""} onClick={() => setDraft({ ...draft, serviceTier: "default" })}>标准</button>{availableServiceTiers.map((tier) => <button key={tier.id} aria-pressed={draft.serviceTier === tier.id} title={tier.description} className={draft.serviceTier === tier.id ? "active" : ""} onClick={() => setDraft({ ...draft, serviceTier: tier.id as ServiceTier })}>{tier.name || tier.id}</button>)}</div></div>}
          </section>
        </div>
        <footer>
          {!saving && (error || restartHint) && (
            <div className="model-settings-feedback" role={error ? "alert" : "status"}>{error || restartHint}</div>
          )}
          <button className="secondary-button" disabled={saving} onClick={onClose}>取消</button>
          <button className="primary-button" disabled={saving || restartBlocked} onClick={() => void save()}>{saving ? "正在保存" : "保存配置"}</button>
        </footer>
      </section>
    </div>
  );
}
