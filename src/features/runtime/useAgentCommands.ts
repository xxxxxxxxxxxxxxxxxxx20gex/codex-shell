import { useCallback } from "react";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import type { ResourceContent } from "../../generated/app-server/ResourceContent";
import type { Model } from "../../generated/app-server/v2/Model";
import type { ModelProviderCapabilitiesReadResponse } from "../../generated/app-server/v2/ModelProviderCapabilitiesReadResponse";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import { assertModelVisibleInput } from "../../shared/modelVisibleInput";
import type { AppServerClient } from "./appServerClient";
import type { RunningTurnKind } from "./useRunningTurns";

type EnsureConnected = () => Promise<AppServerClient>;
type EnsureActiveThread = () => Promise<{ client: AppServerClient; threadId: string }>;

export function useAgentCommands(
  ensureConnected: EnsureConnected,
  ensureActiveThread: EnsureActiveThread,
  currentThreadId: () => string | null,
  projectCwd: string | null,
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void,
  markThreadStopped: (threadId: string) => void,
) {
  const listSkills = useCallback(async (forceReload = false): Promise<SkillMetadata[]> => {
    const client = await ensureConnected();
    const response = await client.listSkills({
      cwds: projectCwd ? [projectCwd] : [],
      forceReload,
    });
    const errors = response.data.flatMap((entry) => entry.errors);
    if (errors.length) throw new Error(errors.map((error) => `${error.path}: ${error.message}`).join("\n"));
    return response.data.flatMap((entry) => entry.skills);
  }, [ensureConnected, projectCwd]);

  const setSkillEnabled = useCallback(async (path: string, enabled: boolean) => {
    const client = await ensureConnected();
    return (await client.writeSkillConfig({ path, enabled })).effectiveEnabled;
  }, [ensureConnected]);

  const listMcpServers = useCallback(async (): Promise<McpServerStatus[]> => {
    const threadId = currentThreadId();
    const client = await ensureConnected();
    const servers: McpServerStatus[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const response = await client.listMcpServers({ threadId, detail: "full", limit: 100, cursor });
      servers.push(...response.data);
      cursor = response.nextCursor;
      if (!cursor) return servers;
    }
    throw new Error("MCP 状态超过 10 页，请减少配置后重试。");
  }, [currentThreadId, ensureConnected]);

  const loginMcpServer = useCallback(async (name: string, environmentId?: string | null) => {
    const threadId = currentThreadId();
    const client = await ensureConnected();
    return (await client.loginMcpServer({ name, threadId, environmentId })).authorizationUrl;
  }, [currentThreadId, ensureConnected]);

  const reloadMcpServers = useCallback(async () => {
    const client = await ensureConnected();
    await client.reloadMcpServers();
  }, [ensureConnected]);

  const readMcpResource = useCallback(async (server: string, uri: string, environmentId?: string | null): Promise<ResourceContent[]> => {
    const threadId = currentThreadId();
    const client = await ensureConnected();
    return (await client.readMcpResource({ server, uri, threadId, environmentId })).contents;
  }, [currentThreadId, ensureConnected]);

  const compactThread = useCallback(async () => {
    const { client, threadId } = await ensureActiveThread();
    markThreadRunning(threadId, null, "compact");
    try {
      await client.compactThread({ threadId });
    } catch (error) {
      markThreadStopped(threadId);
      throw error;
    }
  }, [ensureActiveThread, markThreadRunning, markThreadStopped]);

  const getThreadGoal = useCallback(async (): Promise<ThreadGoal | null> => {
    const { client, threadId } = await ensureActiveThread();
    return (await client.getThreadGoal({ threadId })).goal;
  }, [ensureActiveThread]);

  const setThreadGoal = useCallback(async (objective: string): Promise<ThreadGoal> => {
    assertModelVisibleInput(objective, "长期目标");
    const { client, threadId } = await ensureActiveThread();
    return (await client.setThreadGoal({ threadId, objective, status: "active" })).goal;
  }, [ensureActiveThread]);

  const clearThreadGoal = useCallback(async () => {
    const { client, threadId } = await ensureActiveThread();
    return (await client.clearThreadGoal({ threadId })).cleared;
  }, [ensureActiveThread]);

  const listModels = useCallback(async (): Promise<Model[]> => {
    const client = await ensureConnected();
    const { data, defaultProviderId } = await client.listModelProviders();
    if (!data.some(provider => provider.id === defaultProviderId)) {
      throw new Error("内核未返回当前渠道的模型提供方，请重新连接渠道。");
    }
    const models: Model[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const response = await client.listModels({ modelProvider: defaultProviderId, cursor, limit: 100 });
      models.push(...response.data);
      cursor = response.nextCursor;
      if (!cursor) break;
    }
    return models;
  }, [ensureConnected]);

  const readModelProviderCapabilities = useCallback(async (): Promise<ModelProviderCapabilitiesReadResponse> => {
    const client = await ensureConnected();
    return client.readModelProviderCapabilities();
  }, [ensureConnected]);

  return {
    listSkills,
    setSkillEnabled,
    listMcpServers,
    loginMcpServer,
    reloadMcpServers,
    readMcpResource,
    compactThread,
    getThreadGoal,
    setThreadGoal,
    clearThreadGoal,
    listModels,
    readModelProviderCapabilities,
  };
}
