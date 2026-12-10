import { describe, expect, it } from "vitest";
import type { Model } from "../../generated/app-server/v2/Model";
import {
  activeChannel,
  activeConversation,
  appendOpenAiBuiltinModels,
  createChannel,
  defaultConversation,
  generateChannelId,
  reconcileConversation,
  replaceChannel,
  vendorDescriptor,
} from "./channels";
import type { Channel, ProviderSettings } from "./types";

function model(overrides: Partial<Model> = {}): Model {
  return {
    id: "catalog-model",
    model: "catalog-model",
    upgrade: null,
    upgradeInfo: null,
    availabilityNux: null,
    availableAccessPrograms: null,
    displayName: "Catalog model",
    description: "",
    modelSpecialty: null,
    hidden: false,
    supportedReasoningEfforts: [],
    defaultReasoningEffort: "none",
    inputModalities: ["text"],
    supportsPersonality: false,
    multiAgentVersion: null,
    additionalSpeedTiers: [],
    serviceTiers: [],
    defaultServiceTier: null,
    isDefault: false,
    ...overrides,
  };
}

const openAi: Channel = {
  id: "openai-1",
  vendor: "openai",
  name: "OpenAI 官方",
  baseUrl: "https://api.openai.com/v1",
  catalog: { kind: "vendorDefault" },
  conversation: { modelId: "gpt-test", reasoningEffort: "high", reasoningSummary: "auto", verbosity: "medium", serviceTier: "priority" },
};

const deepSeek: Channel = {
  id: "deepseek-2",
  vendor: "deepseek",
  name: "DeepSeek 官方",
  baseUrl: "https://api.deepseek.com",
  catalog: { kind: "vendorDefault" },
  conversation: { modelId: "deepseek-flash", reasoningEffort: "high", reasoningSummary: null, verbosity: null, serviceTier: "default" },
};

function settings(activeChannelId: string | null, channels: Channel[]): ProviderSettings {
  return { schemaVersion: 2, activeChannelId, channels };
}

describe("channel bookkeeping", () => {
  it("puts the latest general-purpose models first without duplicates", () => {
    const models = appendOpenAiBuiltinModels([]);
    expect(models.map((model) => model.model)).toEqual(["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-astra", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-astra", "gpt-6-sol", "gpt-6-luna"]);
    expect(appendOpenAiBuiltinModels(models)).toHaveLength(8);
  });
  it("preserves Core metadata including hidden flags and case-insensitive aliases", () => {
    const native = model({ id: "native-sol", model: "GPT-6.2-SOL", hidden: true, defaultReasoningEffort: "max" });
    const models = appendOpenAiBuiltinModels([native]);
    expect(models).toHaveLength(8);
    expect(models[1]).toBe(native);
  });
  it("hides known legacy suggestions without deleting their metadata or custom IDs", () => {
    const legacy = ["gpt-4o", "gpt-5.2", "gpt-5.2-codex", "gpt-5.3-codex"];
    const custom = model({ id: "gpt-5.20-custom", model: "gpt-5.20-custom" });
    const models = appendOpenAiBuiltinModels([...legacy.map((id) => model({ id, model: id })), custom]);
    for (const id of legacy) expect(models.find((item) => item.model === id)?.hidden).toBe(true);
    expect(models[models.length - 1]).toBe(custom);
    expect(reconcileConversation({ ...openAi.conversation, modelId: "gpt-5.2", reasoningEffort: null, serviceTier: "default" }, models)).toBeNull();
    expect(appendOpenAiBuiltinModels(models)).toEqual(models);
  });
  it("retains GPT-6 and 6.1 shortcuts and their native metadata", () => {
    for (const id of ["gpt-6-astra", "gpt-6-sol", "gpt-6.1-astra", "gpt-6.1-sol"]) {
      const native = model({ id: `native-${id}`, model: id.toUpperCase(), defaultReasoningEffort: "high" });
      const result = appendOpenAiBuiltinModels([native]);
      expect(result.find(item => item.model.toLowerCase() === id)).toBe(native);
      expect(native.hidden).toBe(false);
      expect(appendOpenAiBuiltinModels([]).find(item => item.model === id)?.hidden).toBe(false);
    }
  });
  it("creates a vendor-shaped channel with an empty conversation", () => {
    const channel = createChannel("deepseek", []);

    expect(channel.vendor).toBe("deepseek");
    expect(channel.name).toBe(vendorDescriptor("deepseek").label);
    expect(channel.baseUrl).toBe("https://api.deepseek.com");
    expect(channel.catalog).toEqual({ kind: "vendorDefault" });
    expect(channel.conversation).toEqual(defaultConversation());
  });

  it("generates channel ids that the credential store accepts", () => {
    const generated = generateChannelId("openai", []);
    expect(generated.startsWith("openai-")).toBe(true);
    expect(generated).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);

    const existing: Channel[] = [{ ...openAi, id: generated }];
    expect(generateChannelId("openai", existing)).not.toBe(generated);
    expect(generateChannelId("deepseek", existing).startsWith("deepseek-")).toBe(true);
  });

  it("falls back to the first channel when the active id is missing", () => {
    expect(activeChannel(settings(null, [openAi, deepSeek]))?.id).toBe("openai-1");
    expect(activeChannel(settings("gone", [openAi, deepSeek]))?.id).toBe("openai-1");
    expect(activeChannel(settings("deepseek-2", [openAi, deepSeek]))?.id).toBe("deepseek-2");
    expect(activeChannel(settings(null, []))).toBeNull();
    expect(activeConversation(settings(null, []))).toEqual(defaultConversation());
  });

  it("replaces only the matching channel and keeps the others untouched", () => {
    const current = settings("openai-1", [openAi, deepSeek]);
    const next = replaceChannel(current, { ...openAi, name: "重命名" });

    expect(next.channels[0].name).toBe("重命名");
    expect(next.channels[1]).toBe(current.channels[1]);
    expect(next.activeChannelId).toBe("openai-1");
  });
});

describe("reconcileConversation", () => {
  const catalog = [
    model({ id: "deepseek-flash", model: "deepseek-flash", isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: "low", description: "" }, { reasoningEffort: "high", description: "" }] }),
    model({ id: "deepseek-v4-pro", model: "deepseek-v4-pro" }),
  ];

  it("preserves custom models not offered by the catalog", () => {
    const reconciled = reconcileConversation({ ...deepSeek.conversation, modelId: "gpt-6-astra" }, catalog);
    expect(reconciled).toBeNull();
    expect(reconcileConversation({ ...deepSeek.conversation, modelId: "" }, catalog)?.modelId).toBe("deepseek-flash");
  });

  it("drops reasoning efforts and service tiers the new catalog does not declare", () => {
    const reconciled = reconcileConversation(
      { ...deepSeek.conversation, modelId: "deepseek-v4-pro", reasoningEffort: "high", serviceTier: "priority" },
      catalog,
    );

    expect(reconciled).toMatchObject({ modelId: "deepseek-v4-pro", reasoningEffort: null, serviceTier: "default" });
  });

  it("keeps supported parameters and reports no change when nothing has to move", () => {
    expect(reconcileConversation(deepSeek.conversation, catalog)).toBeNull();
    expect(reconcileConversation(
      { ...deepSeek.conversation, modelId: "deepseek-flash", reasoningEffort: "high" },
      catalog,
    )).toBeNull();
  });

  it("does nothing while the catalog is still unknown", () => {
    expect(reconcileConversation(deepSeek.conversation, [])).toBeNull();
  });

  it("calibrating one channel cannot change another channel's parameters", () => {
    const current = settings("deepseek-2", [openAi, deepSeek]);
    const reconciled = reconcileConversation({ ...deepSeek.conversation, modelId: "" }, [model({ id: "deepseek-v4-pro", model: "deepseek-v4-pro", isDefault: true })]);
    const next = replaceChannel(current, { ...deepSeek, conversation: reconciled ?? deepSeek.conversation });

    expect(next.channels[0]).toBe(current.channels[0]);
    expect(next.channels[0].conversation).toEqual(openAi.conversation);
    expect(next.channels[1].conversation.modelId).toBe("deepseek-v4-pro");
  });
});
