import type { ThreadSettings } from "../../generated/app-server/v2/ThreadSettings";
import { PERMISSION_MODES, type ThreadPermissions, type PermissionMode } from "../approvals/permissionModes";
import { activeChannel, replaceChannel } from "../models/channels";
import type { ModelSettings, ProviderSettings, ServiceTier } from "../models/types";

function serviceTierFromThread(value: string | null): ServiceTier {
  return value === "priority" || value === "flex" ? value : "default";
}

export function modelSettingsFromThread(
  current: ModelSettings,
  authoritative: ThreadSettings,
): ModelSettings {
  return {
    ...current,
    modelId: authoritative.model,
    reasoningEffort: authoritative.effort,
    reasoningSummary: authoritative.summary,
    serviceTier: serviceTierFromThread(authoritative.serviceTier),
  };
}

/**
 * Core 的 Thread 设置是权威值。写回当前激活渠道自己的那一份参数，
 * 其他渠道保存的参数保持不变。
 */
export function providerSettingsFromThread(
  current: ProviderSettings,
  authoritative: ThreadSettings,
): ProviderSettings {
  const channel = activeChannel(current);
  if (!channel) return current;
  // A resumed thread may report a model outside this gateway's explicit allowlist.
  if (channel.catalog.kind === "gateway" && !channel.catalog.models.some(route => route.id === authoritative.model)) return current;
  const conversation = modelSettingsFromThread(channel.conversation, authoritative);
  return replaceChannel(current, { ...channel, conversation });
}
export function permissionModeFromThread({ activePermissionProfile, sandboxPolicy }: ThreadPermissions): PermissionMode | "custom" {
  if (activePermissionProfile) {
    return PERMISSION_MODES.find(mode => mode.permissions === activePermissionProfile.id)?.id ?? "custom";
  }
  // Older sessions may only carry an effective policy, without profile provenance.
  switch (sandboxPolicy.type) {
    case "dangerFullAccess": return "full";
    case "workspaceWrite": return sandboxPolicy.networkAccess || sandboxPolicy.writableRoots.length ? "custom" : "workspace";
    case "readOnly": return sandboxPolicy.networkAccess ? "custom" : "read";
    case "externalSandbox": return "custom";
  }
}
