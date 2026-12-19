import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { VENDORS, activeChannel, createChannel, defaultConversation, vendorDescriptor } from "./channels";
import { modelIdDisplayName } from "./modelPresentation";
import type { Channel, ChannelSecretChange, DiscoveredModel, ModelRoute, ProviderSettings, VendorId } from "./types";
import { GatewayDirectory } from "./GatewayDirectory";
import { routingChanged } from "./gatewayModels";

interface Props {
  settings: ProviderSettings;
  onSave: (settings: ProviderSettings, requiresRestart?: boolean, secretChange?: ChannelSecretChange) => Promise<void>;
  /** 有回合正在执行时禁止切换渠道：切换必然重启执行核心。 */
  switchDisabled?: boolean;
  syncError?: string;
}

/** 目录可读不代表拥有模型调用权限。 */
interface ChannelProbeReport {
  endpoint: string;
  status: number;
  modelCount: number | null;
  models?: DiscoveredModel[];
  message: string;
}

interface ChannelProbe {
  ok: boolean;
  message: string;
}

interface ChannelDraft {
  id: string;
  vendor: VendorId;
  name: string;
  baseUrl: string;
  modelId: string;
  isNew: boolean;
  rows?: DiscoveredModel[];
  enabled?: ModelRoute[];
  unavailable?: string[];
}

function isTauri() {
  return "__TAURI_INTERNALS__" in window;
}

function destination(url: string) {
  return url.trim().replace(/\/+$/, "");
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

function channelFromDraft(draft: ChannelDraft, existing: Channel | null): Channel {
  const modelId = draft.modelId.trim();
  const manual = draft.vendor === "gateway" || draft.vendor === "yunyi";
  const enabled: ModelRoute[] = draft.enabled?.length ? draft.enabled : manual && modelId ? [{ id: modelId, protocol: "responses" }] : [];
  const conversation = enabled.length && existing?.conversation.modelId !== modelId
    ? defaultConversation() : existing?.conversation ?? defaultConversation();
  return {
    id: draft.id,
    vendor: draft.vendor,
    name: draft.name.trim(),
    baseUrl: draft.baseUrl.trim(),
    catalog: enabled.length ? { kind: "gateway", models: enabled } : { kind: "vendorDefault" },
    conversation: { ...conversation, modelId },
  };
}

export function ProviderChannelsPanel({ settings, onSave, switchDisabled = false, syncError }: Props) {
  const [draft, setDraft] = useState<ChannelDraft | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [keyedChannels, setKeyedChannels] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<ChannelProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const probeRequest = useRef(0);
  const [presenceError, setPresenceError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invoke<string[]>("channel_secret_presence")
      .then((ids) => { if (active) { setKeyedChannels(ids); setPresenceError(""); } })
      .catch((error) => { if (active) setPresenceError(errorMessage(error)); });
    return () => { active = false; };
  }, [syncError]);

  const current = activeChannel(settings);
  const existing = settings.channels.find(channel => channel.id === draft?.id) ?? null;
  const changedAddress = existing && draft && destination(existing.baseUrl) !== destination(draft.baseUrl);
  const needsKey = !!changedAddress && keyedChannels.includes(existing.id) && !apiKey.trim();

  function resetProbe() {
    probeRequest.current++;
    setProbing(false);
    setProbe(null);
  }

  function openDraft(next: ChannelDraft | null) {
    if (busy) return;
    setApiKey("");
    resetProbe();
    setStatus("");
    const channel = settings.channels.find(item => item.id === next?.id);
    const enabled = channel?.catalog.kind === "gateway" ? channel.catalog.models : [];
    setDraft(next && { ...next, enabled, rows: enabled.map(item => ({ ...item, toolOnly: false })) });
  }

  async function testConnection() {
    if (!draft) return;
    const baseUrl = draft.baseUrl.trim();
    if (!baseUrl) {
      setProbe({ ok: false, message: "请先填写 Base URL" });
      return;
    }
    if (!isTauri()) {
      setProbe({ ok: false, message: "连接测试只能在桌面应用中运行" });
      return;
    }
    const request = ++probeRequest.current;
    setProbing(true);
    setProbe(null);
    try {
      const report = await invoke<ChannelProbeReport>("test_channel_connection", {
        baseUrl,
        channelId: draft.isNew ? null : draft.id,
        secret: apiKey.trim() ? apiKey : null,
      });
      if (request !== probeRequest.current) return;
      const ok = report.status >= 200 && report.status < 300 && report.modelCount != null;
      setProbe({ ok, message: report.message });
      if (ok && report.models) {
        const rows = report.models;
        setDraft(current => {
          if (!current) return current;
          const enabled = current.enabled ?? [];
          const selectable = new Set(rows.filter(item => !item.toolOnly).map(item => item.id));
          const retained = enabled.filter(item => selectable.has(item.id));
          const removed = enabled.filter(item => !selectable.has(item.id));
          return { ...current, rows, enabled: retained, unavailable: removed.map(item => item.id),
            modelId: removed.some(item => item.id === current.modelId) ? retained[0]?.id ?? "" : current.modelId };
        });
      }
    } catch (error) {
      if (request === probeRequest.current) setProbe({ ok: false, message: errorMessage(error) });
    } finally {
      if (request === probeRequest.current) setProbing(false);
    }
  }

  async function commit(next: ProviderSettings, requiresRestart: boolean, secretChange?: ChannelSecretChange) {
    resetProbe();
    setBusy(true);
    setStatus("");
    try {
      await onSave(next, requiresRestart, secretChange);
      if (secretChange) setKeyedChannels((ids) => secretChange.secret === null
        ? ids.filter((id) => id !== secretChange.channelId)
        : [...new Set([...ids, secretChange.channelId])]);
      setDraft(null);
      setApiKey("");
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!draft || busy) return;
    if ((!draft.name.trim() && draft.vendor !== "gateway") || !draft.baseUrl.trim()) {
      setStatus("渠道名称与 Base URL 不能为空");
      return;
    }
    const channel = channelFromDraft(draft, existing);
    if (!channel.name) channel.name = hostOf(channel.baseUrl);
    if ((draft.vendor === "gateway" || draft.vendor === "yunyi" || draft.unavailable?.length) && !channel.conversation.modelId) {
      setStatus("请获取并勾选对话模型，或填写默认模型 ID。");
      return;
    }
    if (channel.catalog.kind === "gateway" && !channel.catalog.models.some(m => m.id === channel.conversation.modelId)) {
      setStatus("请选择已启用的默认模型。");
      return;
    }
    const channels = existing
      ? settings.channels.map((current) => (current.id === channel.id ? channel : current))
      : [...settings.channels, channel];
    const activeChannelId = settings.activeChannelId ?? channel.id;
    const baseUrlChanged = Boolean(existing) && existing?.baseUrl !== channel.baseUrl;
    const requiresRestart = activeChannelId === channel.id && (Boolean(apiKey) || !existing || baseUrlChanged || routingChanged(existing?.catalog, channel.catalog));

    if (requiresRestart && switchDisabled) {
      setStatus("有回合正在执行，完成或中断后再修改会重启执行核心的渠道");
      return;
    }

    if (apiKey && !isTauri()) {
      setStatus("密钥只能在桌面应用中保存");
      return;
    }
    await commit({ ...settings, channels, activeChannelId }, requiresRestart, apiKey ? { channelId: channel.id, secret: apiKey } : undefined);
  }

  async function remove(channel: Channel) {
    if (switchDisabled && settings.activeChannelId === channel.id) {
      setPendingDelete(null);
      setStatus("有回合正在执行，完成或中断后再删除当前生效的渠道");
      return;
    }
    const channels = settings.channels.filter((current) => current.id !== channel.id);
    const activeChannelId = settings.activeChannelId === channel.id
      ? channels[0]?.id ?? null
      : settings.activeChannelId;
    setPendingDelete(null);
    await commit({ ...settings, channels, activeChannelId }, settings.activeChannelId === channel.id, { channelId: channel.id, secret: null });
  }

  return (
    <div className="preferences-section preferences-providers">
      <h3>{draft ? (draft.isNew ? `新增 ${vendorDescriptor(draft.vendor).label} 渠道` : "编辑渠道") : "模型渠道"}</h3>
      {!draft && syncError ? <div className="channel-sync-failure">
        <span role="alert">{status || syncError}</span>
        <button type="button" className="secondary-button" disabled={busy || switchDisabled} onClick={() => void commit(settings, false)}>{busy ? "同步中…" : "重试同步"}</button>
      </div> : !draft?.isNew && <p>{draft ? vendorDescriptor(draft.vendor).label : "切换渠道会重启执行核心。"}</p>}
      {!draft && VENDORS.map((vendor) => {
        const channels = settings.channels.filter((channel) => channel.vendor === vendor.id);
        return (
          <section className="preferences-group channel-vendor" key={vendor.id} aria-label={vendor.label}>
            <header>
              <strong>{vendor.label}</strong>
              <button
                className="secondary-button"
                aria-label={`新增渠道 · ${vendor.label}`}
                type="button"
                disabled={busy}
                onClick={() => openDraft({
                  id: createChannel(vendor.id, settings.channels).id,
                  vendor: vendor.id,
                  name: vendor.id === "yunyi" ? vendor.label : "",
                  baseUrl: vendor.defaultBaseUrl,
                  modelId: "",
                  isNew: true,
                })}
              >
                <Plus aria-hidden="true" />新增渠道
              </button>
            </header>
            {channels.length === 0 && <p className="channel-empty">尚未配置渠道</p>}
            {channels.map((channel) => (
              <article className={`channel-row ${channel.id === current?.id ? "active" : ""}`} key={channel.id} aria-label={channel.name}>
                <div className="channel-row-main">
                  <strong title={channel.name}>{channel.name}</strong>
                  <small>
                    {hostOf(channel.baseUrl)} · {channel.conversation.modelId ? modelIdDisplayName(channel.conversation.modelId) : "目录默认模型"} · {keyedChannels.includes(channel.id) ? "已保存密钥" : "未保存密钥"}
                  </small>
                </div>
                <div className="channel-row-actions">
                  {channel.id === current?.id
                    ? <span className="channel-active-flag">{busy ? "同步中" : syncError ? "待同步" : <><Check aria-hidden="true" />当前</>}</span>
                    : <button
                        className="secondary-button"
                        type="button"
                        disabled={busy || switchDisabled}
                        title={switchDisabled ? "有回合正在执行，完成或中断后再切换渠道" : `切换到 ${channel.name}`}
                        onClick={() => void commit({ ...settings, activeChannelId: channel.id }, true)}
                      >激活</button>}
                  <CompactIconButton
                    label={`编辑 ${channel.name}`}
                    icon={<Pencil aria-hidden="true" />}
                    title="编辑渠道"
                    disabled={busy}
                    onClick={() => openDraft({ id: channel.id, vendor: channel.vendor, name: channel.name, baseUrl: channel.baseUrl, modelId: channel.conversation.modelId, isNew: false })}
                  />
                  <CompactIconButton disabled={busy} label={`删除 ${channel.name}`} title="删除渠道" className="danger"
                    icon={<Trash2 aria-hidden="true" />} onClick={() => setPendingDelete(channel.id)} />
                </div>
                {pendingDelete === channel.id && (
                  <div className="channel-confirm">
                    <span>删除后该渠道的密钥也会移除，历史对话不受影响。</span>
                    <button type="button" className="secondary-button" onClick={() => setPendingDelete(null)}>取消</button>
                    <button type="button" disabled={busy} className="secondary-button danger-button" onClick={() => void remove(channel)}>确认删除</button>
                  </div>
                )}
              </article>
            ))}
          </section>
        );
      })}
      {draft && (
        <section className="channel-editor" inert={busy} onChange={() => setStatus("")}>
          <label className="preferences-field"><span>名称</span><input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="例如 官方直连、备用中转" /></label>
          <label className="preferences-field"><span>Base URL</span><input value={draft.baseUrl} onChange={(event) => {
            resetProbe();
            const changed = destination(event.target.value) !== destination(draft.baseUrl);
            if (changed) setApiKey("");
            setDraft({ ...draft, baseUrl: event.target.value, ...(changed && {
              rows: [], enabled: [], unavailable: [], modelId: draft.enabled?.length ? "" : draft.modelId,
            }) });
          }} /></label>
          <label className="preferences-field"><span>API Key</span><input type="password" value={apiKey} onChange={(event) => {
            resetProbe();
            setApiKey(event.target.value);
            setDraft({ ...draft, rows: draft.enabled?.map(item => ({ ...item, toolOnly: false })), unavailable: [] });
          }} placeholder={changedAddress || draft.isNew ? "填写此地址的 API Key" : "保留为空则继续使用已保存的密钥"} autoComplete="off" /></label>
          <label className="preferences-field"><span>默认模型 ID</span><input value={draft.modelId} onChange={(event) => setDraft({ ...draft, modelId: event.target.value })} placeholder="留空则使用该渠道目录的默认模型" /></label>
          <small className="preferences-hint">{needsKey ? "地址已更改，请重新填写 API Key。" : "密钥保存在 Windows 凭据管理器中。"}</small>
          {probe && (
            <small className={`channel-probe ${probe.ok ? "ok" : "error"}`} role="status">
              {probe.ok ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
              {probe.message}
            </small>
          )}
          {!!draft.unavailable?.length && <small className="preferences-hint" role="status">
            有 {draft.unavailable.length} 个原模型未列为对话模型，已取消勾选。取消编辑可保留原配置。
          </small>}
          {(!!draft.rows?.length || draft.vendor === "gateway" || draft.vendor === "yunyi") && (
            <GatewayDirectory rows={draft.rows ?? []} enabled={draft.enabled ?? []} modelId={draft.modelId}
              onChange={(enabled, modelId, added) => setDraft({ ...draft, enabled, modelId,
                rows: added ? [...(draft.rows ?? []), added] : draft.rows })} />
          )}
          <div className="channel-editor-actions">
            <button type="button" className="secondary-button" disabled={probing || busy || needsKey} onClick={() => void testConnection()}>{probing ? "正在测试" : "测试连接并获取模型"}</button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => openDraft(null)}>取消</button>
            <button type="button" className="primary-button" disabled={busy || needsKey} onClick={() => void saveDraft()}>{busy ? "正在保存" : "保存渠道"}</button>
          </div>
        </section>
      )}
      {!draft && presenceError && <div role="alert" className="form-status">{presenceError}</div>}
      {status && (draft || !syncError) && <div role="alert" className="form-status">{status}</div>}
    </div>
  );
}
