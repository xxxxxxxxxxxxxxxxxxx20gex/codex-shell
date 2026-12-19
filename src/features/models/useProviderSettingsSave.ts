import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../../shared/errors";
import type { AgentSession } from "../runtime/useAgentSession";
import { activeChannel, reconcileConversation, replaceChannel } from "./channels";
import { gatewayModels, routingChanged } from "./gatewayModels";
import type { ChannelSecretChange, ProviderSettings } from "./types";

export function useProviderSettingsSave(
  settings: ProviderSettings,
  setSettings: Dispatch<SetStateAction<ProviderSettings>>,
  session: AgentSession,
  ready: boolean,
  synchronize: (next: ProviderSettings) => Promise<void>,
) {
  const saving = useRef(false);
  const persisted = useRef<ProviderSettings | null>(null);
  const restartRequired = useRef(false);
  const synchronizationRequired = useRef(false);
  const [syncFailure, setSyncFailure] = useState<{ settings: ProviderSettings; message: string } | null>(null);

  async function save(next: ProviderSettings, requiresRestart = false, secretChange?: ChannelSecretChange) {
    if (!ready) throw new Error("模型配置尚未成功读取，请修复配置后重新启动");
    if (saving.current) throw new Error("渠道配置正在保存，请稍后重试");
    const previous = activeChannel(settings);
    const target = activeChannel(next);
    if (target?.catalog.kind === "gateway" && !target.catalog.models.some(m => m.id === target.conversation.modelId)) {
      throw new Error("请先在渠道中启用该模型，或选择已启用的模型。");
    }
    const restart = restartRequired.current || requiresRestart || previous?.id !== target?.id
      || previous?.baseUrl !== target?.baseUrl || previous?.vendor !== target?.vendor
      || routingChanged(previous?.catalog, target?.catalog)
      || previous?.conversation.verbosity !== target?.conversation.verbosity
      || (secretChange !== undefined && secretChange.channelId === target?.id);
    const release = restart ? session.acquireRuntimeChange() : () => {};
    saving.current = true;
    let committed = false;
    try {
      if ("__TAURI_INTERNALS__" in window) {
        await invoke("save_model_settings", { settings: next, expected: persisted.current ?? settings, secretChange });
      }
      persisted.current = next;
      committed = true;
      restartRequired.current = restart;
      synchronizationRequired.current ||= restart || JSON.stringify(previous?.conversation) !== JSON.stringify(target?.conversation);
      // Thread 恢复读取 Hook 参数，必须先提交新渠道的 React 状态。
      flushSync(() => setSettings(next));
      if (restart) {
        if (!await session.restart(Boolean(target))) throw new Error("执行核心重启失败");
        if (target) {
          const core = await session.listModels();
          const reconciled = reconcileConversation(target.conversation, target.catalog.kind === "gateway"
            ? gatewayModels(target.catalog.models, core) : core);
          if (reconciled) {
            const calibrated = replaceChannel(next, { ...target, conversation: reconciled });
            if ("__TAURI_INTERNALS__" in window) await invoke("save_model_settings", { settings: calibrated, expected: next });
            next = calibrated;
            persisted.current = next;
            flushSync(() => setSettings(next));
          }
        }
      }
      if (target && synchronizationRequired.current) await synchronize(next);
      flushSync(() => setSettings({ ...next }));
      restartRequired.current = false;
      synchronizationRequired.current = false;
      setSyncFailure(null);
    } catch (error) {
      const message = committed ? `配置已保存，但运行状态同步失败：${errorMessage(error)}。请重试保存。` : errorMessage(error);
      // 会话切换会回填当前线程参数；重试必须使用已经落盘的渠道快照。
      if (committed) setSyncFailure({ settings: next, message });
      throw new Error(message);
    } finally {
      saving.current = false;
      release();
    }
  }

  return { save, saving, persisted, syncFailure };
}
