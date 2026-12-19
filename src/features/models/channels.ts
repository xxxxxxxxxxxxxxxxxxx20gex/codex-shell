import type { Channel, ModelSettings, ProviderSettings, VendorId } from "./types";
import type { Model } from "../../generated/app-server/v2/Model";

export interface VendorDescriptor {
  id: VendorId;
  label: string;
  defaultBaseUrl: string;
}

/** 内置厂商表。厂商只描述协议差异，不描述用户选择。 */
export const VENDORS: VendorDescriptor[] = [
  {
    id: "openai",
    label: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    defaultBaseUrl: "https://api.deepseek.com",
  },
  { id: "yunyi", label: "云驿", defaultBaseUrl: "https://gateway.doublell.online/v1" },
  { id: "gateway", label: "自定义网关", defaultBaseUrl: "" },
];

// Product shortcuts, not a claim of gateway availability. Core metadata wins when available.
const OPENAI_BUILTIN_MODEL_IDS = [
  "gpt-6.2-astra", "gpt-6.2-sol",
  "gpt-6.1-astra", "gpt-6.1-sol", "gpt-6.1-terra",
  "gpt-6-astra", "gpt-6-sol", "gpt-6-luna",
] as const;
// Exact known families only: do not suppress gateway IDs such as gpt-5.20-custom.
const LEGACY_OPENAI_MODEL_ID = /^gpt-(?:3\.5-turbo|4(?:o|\.1)?|4-turbo|5(?:\.[0-6])?)(?:-(?:codex|mini|nano|pro|chat-latest|sol|astra|codex-mini|codex-max))?(?:-\d{4}-\d{2}-\d{2})?$/i;

export function appendOpenAiBuiltinModels(models: Model[]): Model[] {
  const builtins: Model[] = OPENAI_BUILTIN_MODEL_IDS.map((id) => models.find((model) =>
    model.id.toLowerCase() === id || model.model.toLowerCase() === id,
  ) ?? ({
    id, model: id, upgrade: null, upgradeInfo: null, availabilityNux: null, availableAccessPrograms: null,
    displayName: id, description: "栖舟内置 GPT 模型 ID", modelSpecialty: null,
    hidden: false, supportedReasoningEfforts: (id === "gpt-6.1-terra" || id === "gpt-6-luna"
      ? ["none", "low", "medium", "high", "xhigh", "max"]
      : ["low", "medium", "high"]).map((reasoningEffort) => ({ reasoningEffort, description: reasoningEffort })),
    defaultReasoningEffort: "medium", inputModalities: ["text", "image"], supportsPersonality: false,
    multiAgentVersion: null, additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null, isDefault: false,
  }));
  const builtinIds = new Set<string>(OPENAI_BUILTIN_MODEL_IDS);
  return [...builtins, ...models
    .filter((model) => !builtinIds.has(model.id.toLowerCase()) && !builtinIds.has(model.model.toLowerCase()))
    .map((model) => LEGACY_OPENAI_MODEL_ID.test(model.model) || LEGACY_OPENAI_MODEL_ID.test(model.id)
      ? { ...model, hidden: true }
      : model)];
}

export function vendorDescriptor(vendor: VendorId): VendorDescriptor {
  return VENDORS.find((descriptor) => descriptor.id === vendor) ?? VENDORS[0];
}

export function defaultConversation(): ModelSettings {
  return {
    modelId: "",
    reasoningEffort: null,
    reasoningSummary: null,
    verbosity: null,
    serviceTier: "default",
  };
}

const CHANNEL_ID_ALPHABET = "0123456789abcdef";

export function generateChannelId(vendor: VendorId, existing: Channel[]): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    let suffix = "";
    for (let index = 0; index < 8; index += 1) {
      suffix += CHANNEL_ID_ALPHABET[Math.floor(Math.random() * CHANNEL_ID_ALPHABET.length)];
    }
    const candidate = `${vendor}-${suffix}`;
    if (!existing.some((channel) => channel.id === candidate)) return candidate;
  }
  return `${vendor}-${Date.now().toString(16).slice(-8)}`;
}

export function createChannel(vendor: VendorId, existing: Channel[]): Channel {
  const descriptor = vendorDescriptor(vendor);
  return {
    id: generateChannelId(vendor, existing),
    vendor,
    name: descriptor.label,
    baseUrl: descriptor.defaultBaseUrl,
    catalog: { kind: "vendorDefault" },
    conversation: defaultConversation(),
  };
}

export function activeChannel(settings: ProviderSettings): Channel | null {
  if (settings.activeChannelId) {
    const match = settings.channels.find((channel) => channel.id === settings.activeChannelId);
    if (match) return match;
  }
  return settings.channels[0] ?? null;
}

export function activeConversation(settings: ProviderSettings): ModelSettings {
  return activeChannel(settings)?.conversation ?? defaultConversation();
}

export function replaceChannel(settings: ProviderSettings, channel: Channel): ProviderSettings {
  return {
    ...settings,
    channels: settings.channels.map((current) => (current.id === channel.id ? channel : current)),
  };
}

function conversationEquals(left: ModelSettings, right: ModelSettings): boolean {
  return (
    left.modelId === right.modelId
    && left.reasoningEffort === right.reasoningEffort
    && left.reasoningSummary === right.reasoningSummary
    && left.verbosity === right.verbosity
    && left.serviceTier === right.serviceTier
  );
}

/**
 * 把渠道参数收敛到当前模型目录允许的范围。
 *
 * 切换渠道会换掉整个模型目录，因此模型 ID 和推理档位可能不再存在。收敛规则：
 * 显式自定义模型保留原参数；空模型选择目录默认项，已知模型不支持的推理档位回退为「不覆盖」，
 * 服务层级回退为 `default`。返回 `null` 表示无需写回，避免无意义的状态更新。
 */
export function reconcileConversation(
  conversation: ModelSettings,
  models: Model[],
): ModelSettings | null {
  if (models.length === 0) return null;
  if (conversation.modelId && !models.some((model) => model.model === conversation.modelId || model.id === conversation.modelId)) return null;
  const selected = models.find(
    (model) => model.model === conversation.modelId || model.id === conversation.modelId,
  ) ?? models.find((model) => model.isDefault) ?? models[0];
  const supportedEfforts = selected.supportedReasoningEfforts ?? [];
  const reasoningEffort = conversation.reasoningEffort === null
    || supportedEfforts.some((option) => option.reasoningEffort === conversation.reasoningEffort)
    ? conversation.reasoningEffort
    : null;
  const tiers = selected.serviceTiers ?? [];
  const serviceTier = conversation.serviceTier === "default"
    || tiers.some((tier) => tier.id === conversation.serviceTier)
    ? conversation.serviceTier
    : "default";
  const next: ModelSettings = {
    ...conversation,
    modelId: selected.model,
    reasoningEffort,
    serviceTier,
  };
  return conversationEquals(next, conversation) ? null : next;
}
