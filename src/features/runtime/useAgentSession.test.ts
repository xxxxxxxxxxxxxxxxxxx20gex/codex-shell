import { describe, expect, it, vi } from "vitest";
import {
  isModelMetadataFallbackWarning,
  isOmittedServiceTierWarning,
  isExpectedDevelopmentFeatureWarning,
  sendOrQueue,
  updateRetryingError,
  visibleRetryingMessage,
} from "./useAgentSession";
import { windowsSandboxSetupMessage } from "./windowsSandbox";

describe("model metadata fallback warning", () => {
  it.each([
    "Model metadata for `gpt-6.2-astra` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.",
    "Model metadata for 'gpt-6-sol' not found. Defaulting to fallback metadata: this can degrade performance and cause issues.",
    'Model metadata for "gateway/custom" not found. Defaulting to fallback metadata.',
  ])("silences the known informational message: %s", message => {
    expect(isModelMetadataFallbackWarning(message)).toBe(true);
  });

  it("does not suppress missing models or failure to apply fallback", () => {
    expect(isModelMetadataFallbackWarning("Model `gpt-6.2-astra` not found")).toBe(false);
    expect(isModelMetadataFallbackWarning("Model metadata for 'gateway/custom' not found. Defaulting to fallback metadata failed.")).toBe(false);
  });
});

describe("unsupported service tier warning", () => {
  const warning = "Configured service tier `priority` is not advertised as supported for model `gpt-6.1-sol` and will be omitted from requests.";

  it("silences only the omitted-tier notice for the active model", () => {
    expect(isOmittedServiceTierWarning(warning, "gpt-6.1-sol")).toBe(true);
    expect(isOmittedServiceTierWarning(warning, "gpt-6-sol")).toBe(false);
    expect(isOmittedServiceTierWarning("Configured service tier `priority` failed for model `gpt-6.1-sol`.", "gpt-6.1-sol")).toBe(false);
  });
});

describe("expected development feature warning", () => {
  it("silences the Core notice for the migration flag enabled by CS", () => {
    expect(isExpectedDevelopmentFeatureWarning("Under-development features enabled: background_paginated_rollout_migration. Under-development features are incomplete.")).toBe(true);
    expect(isExpectedDevelopmentFeatureWarning("Under-development features enabled: another_feature.")).toBe(false);
    expect(isExpectedDevelopmentFeatureWarning("background_paginated_rollout_migration failed")).toBe(false);
  });
});

describe("Windows Sandbox setup notice", () => {
  it("points an unconfigured sandbox to the administrator setup action", () => {
    expect(windowsSandboxSetupMessage("notConfigured")).toBe(
      "请前往“设置 → 运行环境”，点击“使用管理员权限配置”。",
    );
  });

  it("points a sandbox update to the same administrator setup action", () => {
    expect(windowsSandboxSetupMessage("updateRequired")).toBe(
      "Windows Sandbox 需要更新。请前往“设置 → 运行环境”，点击“使用管理员权限配置”。",
    );
  });
});

describe("retrying error lifecycle", () => {
  it("clears a retry banner when the matching Turn settles", () => {
    const retrying = updateRetryingError(null, {
      type: "retrying",
      threadId: "thread-1",
      message: "Reconnecting... 1/5",
    });

    expect(visibleRetryingMessage(retrying, "thread-1")).toBe("Reconnecting... 1/5");
    expect(updateRetryingError(retrying, { type: "settled", threadId: "thread-1" })).toBeNull();
  });

  it("does not leak retry banners into another Session or clear unrelated retries", () => {
    const retrying = {
      threadId: "thread-1",
      message: "Reconnecting... 2/5",
    };

    expect(visibleRetryingMessage(retrying, "thread-2")).toBe("");
    expect(updateRetryingError(retrying, { type: "settled", threadId: "thread-2" })).toEqual(retrying);
  });
});

describe("sendOrQueue", () => {
  it("queues a follow-up while the active Turn is running", async () => {
    const send = vi.fn(async () => true);
    const queue = vi.fn(() => true);

    await expect(sendOrQueue({ running: true, send, queue }, "next task", [], [], "default"))
      .resolves.toBe(true);
    expect(queue).toHaveBeenCalledWith("next task", [], [], "default", []);
    expect(send).not.toHaveBeenCalled();
  });

  it("starts a Turn while the Session is idle", async () => {
    const send = vi.fn(async () => true);
    const queue = vi.fn(() => true);

    await expect(sendOrQueue({ running: false, send, queue }, "new task", [], [], "plan"))
      .resolves.toBe(true);
    expect(send).toHaveBeenCalledWith("new task", [], [], "plan", []);
    expect(queue).not.toHaveBeenCalled();
  });
});
