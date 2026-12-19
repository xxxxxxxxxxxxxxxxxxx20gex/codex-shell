import type { ReasoningSummary } from "../../generated/app-server/ReasoningSummary";

type ReasoningEffort = string;
export type Verbosity = "low" | "medium" | "high";
export type ServiceTier = "default" | "priority" | "flex";

/**
 * 一个渠道自己的对话参数。
 *
 * 每个渠道各持有一份，切换渠道只切换使用哪一份，不会覆盖其他渠道已经调好的值。
 */
export interface ModelSettings {
  modelId: string;
  reasoningEffort: ReasoningEffort | null;
  reasoningSummary: ReasoningSummary | null;
  verbosity: Verbosity | null;
  serviceTier: ServiceTier;
}

export type VendorId = "openai" | "deepseek" | "yunyi" | "gateway";

export type ModelProtocol = "responses" | "chat" | "claude" | "gemini";
export interface ModelRoute { id: string; protocol: ModelProtocol }
export interface DiscoveredModel { id: string; protocol: ModelProtocol | null; toolOnly: boolean }
type ChannelCatalog = { kind: "vendorDefault" } | { kind: "file"; path: string } | { kind: "gateway"; models: ModelRoute[] };

/** 渠道 = 路由 + 模型目录 + 该渠道的对话参数。密钥不在这里，只以 `id` 索引系统凭据。 */
export interface Channel {
  id: string;
  vendor: VendorId;
  name: string;
  baseUrl: string;
  catalog: ChannelCatalog;
  conversation: ModelSettings;
}

/** 渠道列表与当前激活渠道。同一时刻只有一个渠道生效。 */
export interface ProviderSettings {
  schemaVersion: number;
  activeChannelId: string | null;
  channels: Channel[];
}

export interface ChannelSecretChange {
  channelId: string;
  secret: string | null;
}

export type ThemePreference = "dark" | "light" | "system";

export interface PersonalizationSettings {
  smartTitles: boolean;
  uiAnimations: boolean;
  customInstructions: string;
  theme: ThemePreference;
  contentWidth: "standard" | "wide" | "full";
}
