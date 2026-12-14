import { describe, expect, it } from "vitest";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { Turn } from "../../generated/app-server/v2/Turn";
import { buildUserInput } from "./sessionInput";
import { agentSessionReducer, initialAgentSessionState } from "./sessionState";

function turn(id: string, items: ThreadItem[] = []): Turn {
  return {
    id,
    items,
    clientTurnId: null, rootTurnId: null, itemsView: "full",
    status: "inProgress",
    error: null,
    startedAt: 1,
    completedAt: null,
    durationMs: null,
  };
}

function thread(turns: Turn[] = []): Thread {
  return {
    id: "thread-1",
    environments: null,
    sessionId: "thread-1",
    attachedToThreadId: null, daybreakProgramPropagationEnrolled: null, forkedFromId: null,
    parentThreadId: null,
    preview: "历史任务",
    ephemeral: false,
    section: null,
    sectionEnteredAt: null,
    projectId: null,
    historyMode: "legacy",
    extra: null,
    model: null,
    reasoningEffort: null,
    canAcceptDirectInput: null,
    modelProvider: "openai",
    createdAt: 1,
    updatedAt: 2,
    recencyAt: 2,
    status: { type: "idle" },
    path: null,
    cwd: "C:\\work",
    cliVersion: "test",
    originator: null,
    source: "appServer",
    threadSource: null,
    agentNickname: null,
    agentRole: null,
    gitInfo: null,
    name: null,
    daybreakEnabled: null,
    turns,
  };
}

function userMessage(id: string, text: string): Extract<ThreadItem, { type: "userMessage" }> {
  return {
    type: "userMessage",
    id,
    clientId: null,
    content: [{ type: "text", text, text_elements: [] }],
  };
}

describe("optimistic steering", () => {
  const input = buildUserInput("follow up", [], [], []);
  const start = () => agentSessionReducer(initialAgentSessionState, { type: "loadThread", thread: thread([turn("turn-1", [userMessage("original", "initial")])]) });
  const submit = (state: ReturnType<typeof start>, clientId = "steer-1") => agentSessionReducer(state, { type: "optimisticSteer", threadId: "thread-1", turnId: "turn-1", clientId, userInput: input });
  const confirm = (state: ReturnType<typeof start>, clientId = "steer-1") => agentSessionReducer(state, { type: "itemCompleted", notification: { completedAtMs: 1000, threadId: "thread-1", turnId: "turn-1", item: { ...userMessage(`persisted-${clientId}`, "follow up"), clientId } } });

  it("appends immediately to a turn that already contains user input and matches identical sends by client ID", () => {
    let state = submit(submit(start()), "steer-2");
    expect(state.turns[0].items.map((i) => i.id)).toEqual(["original", "local-user:steer:steer-1", "local-user:steer:steer-2"]);
    state = confirm(state);
    expect(state.turns[0].items.map((i) => i.id)).toEqual(["original", "local-user:steer:steer-2", "persisted-steer-1"]);
    state = confirm(confirm(state, "steer-2"));
    expect(state.turns[0].items).toHaveLength(3);
    expect(state.turns[0].items.some((i) => i.id.startsWith("local-user:"))).toBe(false);
  });

  it.each(["full", "summary"] as const)("retains unconfirmed input through %s completion and reconciles late confirmation", (itemsView) => {
    const state = agentSessionReducer(submit(start()), { type: "turnCompleted", completedAt: 10, notification: { threadId: "thread-1", turn: { ...turn("turn-1", [userMessage("original", "initial")]), itemsView, status: "completed" } } });
    expect(state.turns[0].items[state.turns[0].items.length - 1]?.id).toBe("local-user:steer:steer-1");
    expect(confirm(state).turns[0].items.map((i) => i.id)).toEqual(["original", "persisted-steer-1"]);
  });

  it("reconciles a full completion snapshot and does not erase a confirmed message on late failure", () => {
    let state = agentSessionReducer(submit(start()), { type: "turnCompleted", completedAt: 10, notification: { threadId: "thread-1", turn: { ...turn("turn-1", [userMessage("original", "initial"), { ...userMessage("confirmed", "follow up"), clientId: "steer-1" }]), status: "completed" } } });
    state = agentSessionReducer(state, { type: "steerFailed", threadId: "thread-1", clientId: "steer-1" });
    expect(state.turns[0].items.map((i) => i.id)).toEqual(["original", "confirmed"]);
  });

  it("removes only rejected local input and ignores another thread's late actions", () => {
    const state = submit(submit(start()), "steer-2");
    const failed = agentSessionReducer(state, { type: "steerFailed", threadId: "thread-1", clientId: "steer-1" });
    expect(failed.turns[0].items.map((i) => i.id)).toEqual(["original", "local-user:steer:steer-2"]);
    expect(agentSessionReducer(state, { type: "steerFailed", threadId: "other", clientId: "steer-1" })).toBe(state);
    expect(agentSessionReducer(state, { type: "optimisticSteer", threadId: "other", turnId: "turn-1", clientId: "steer-3", userInput: input })).toBe(state);
  });
});

describe("agentSessionReducer", () => {
  it("reconciles identical submissions by ID even when completion precedes the RPC", () => {
    const userInput = buildUserInput("same", [], [], []);
    const pending = { type: "optimisticTurnSubmitted" as const, submittedAt: 2, userInput, clientId: "a" };
    let state = agentSessionReducer(initialAgentSessionState, pending);
    state = agentSessionReducer(state, { ...pending, clientId: "b" });
    const confirmed = { ...userMessage("persisted", "same"), clientId: "a" };
    const completed = { ...turn("real", [confirmed]), status: "completed" as const };
    state = agentSessionReducer(state, { type: "turnCompleted", completedAt: 5, notification: { threadId: "thread-1", turn: completed } });
    expect(state.turns.map(t => t.id)).toEqual(["local-turn:b", "real"]);
    state = agentSessionReducer(state, { ...pending, type: "turnSubmitted", turn: turn("real") });
    state = agentSessionReducer(state, { type: "turnSubmissionFailed", clientId: "b" });
    expect(state.turns).toMatchObject([{ id: "real", status: "completed", items: [confirmed] }]);
  });

  it("loads persisted multi-turn history", () => {
    const first = { ...turn("turn-1", [userMessage("user-1", "第一问")]), status: "completed" } as Turn;
    const second = { ...turn("turn-2", [userMessage("user-2", "第二问")]), status: "completed" } as Turn;

    const state = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([first, second]),
    });

    expect(state.turns).toEqual([first, second]);
  });

  it("appends submitted turns without replacing earlier turns", () => {
    const first = turn("turn-1", [userMessage("user-1", "第一问")]);
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([first]),
    });

    const state = agentSessionReducer(loaded, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-2"),
      userInput: [{ type: "text", text: "第二问", text_elements: [] }],
      submittedAt: 1,
    });

    expect(state.turns.map((item) => item.id)).toEqual(["turn-1", "turn-2"]);
    expect(state.turns[1].items[0]).toMatchObject({ type: "userMessage" });
  });

  it("keeps optimistic file and image attachments until the persisted user item arrives", () => {
    const input = buildUserInput(
      "检查",
      [{ name: "README.md", path: "C:\\work\\README.md" }],
      [],
      [{ name: "screen.png", path: "C:\\work\\screen.png" }],
    );

    const state = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-1"),
      userInput: input,
      submittedAt: 1,
    });

    expect(state.turns[0].items).toEqual([{
      type: "userMessage",
      id: "local-user:turn-1",
      clientId: "initial",
      content: input,
    }]);
  });

  it("keeps the synthetic user item returned for an inline Review", () => {
    const reviewTurn = turn("review-turn", [userMessage("review-target", "审查未提交更改")]);

    const state = agentSessionReducer(initialAgentSessionState, {
      type: "turnStarted",
      turn: reviewTurn,
      startedAt: 1,
    });

    expect(state.turns).toEqual([{ ...reviewTurn, startedAt: 1 }]);
  });

  it("keeps the earliest local clock fallback across turn lifecycle events", () => {
    const submitted = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: { ...turn("turn-1"), startedAt: null },
      userInput: [{ type: "text", text: "问题", text_elements: [] }],
      submittedAt: 100,
    });
    const started = agentSessionReducer(submitted, {
      type: "turnStarted",
      turn: { ...turn("turn-1"), startedAt: null },
      startedAt: 101,
    });
    const completed = agentSessionReducer(started, {
      type: "turnCompleted",
      notification: {
        threadId: "thread-1",
        turn: { ...turn("turn-1"), status: "completed", startedAt: null },
      },
      completedAt: 108,
    });

    expect(started.turns[0].startedAt).toBe(100);
    expect(completed.turns[0]).toMatchObject({ startedAt: 100, completedAt: 108 });
  });

  it("replaces the optimistic user item when the persisted item starts", () => {
    const submitted = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-1"),
      userInput: [{ type: "text", text: "真实问题", text_elements: [] }],
      submittedAt: 1,
    });
    const persisted = { ...userMessage("user-1", "真实问题"), clientId: "initial" };

    const state = agentSessionReducer(submitted, {
      type: "itemStarted",
      notification: { threadId: "thread-1", turnId: "turn-1", item: persisted, startedAtMs: 1 },
    });

    expect(state.turns[0].items).toEqual([persisted]);
  });

  it("confirms a user message in its original slot after later activity has arrived", () => {
    const submitted = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted", clientId: "initial", turn: turn("turn-1"),
      userInput: buildUserInput("first", [], [], []), submittedAt: 1,
    });
    const activity = agentSessionReducer(submitted, {
      type: "itemStarted", notification: { threadId: "thread-1", turnId: "turn-1", startedAtMs: 2,
        item: { type: "reasoning", id: "activity", summary: ["checking"], content: [] } },
    });
    const confirmed = agentSessionReducer(activity, {
      type: "itemStarted", notification: { threadId: "thread-1", turnId: "turn-1", startedAtMs: 1,
        item: { ...userMessage("persisted", "first"), clientId: "initial" } },
    });
    expect(confirmed.turns[0].items.map(item => item.id)).toEqual(["persisted", "activity"]);
  });

  it("accumulates streamed agent message deltas", () => {
    const submitted = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-1"),
      userInput: [{ type: "text", text: "问题", text_elements: [] }],
      submittedAt: 1,
    });
    const first = agentSessionReducer(submitted, {
      type: "agentDelta",
      notification: { threadId: "thread-1", turnId: "turn-1", itemId: "agent-1", delta: "你" },
    });
    const second = agentSessionReducer(first, {
      type: "agentDelta",
      notification: { threadId: "thread-1", turnId: "turn-1", itemId: "agent-1", delta: "好" },
    });

    const items = second.turns[0].items;
    expect(items[items.length - 1]).toMatchObject({ type: "agentMessage", text: "你好" });
  });

  it("uses the completed turn as the final persisted state", () => {
    const submitted = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-1"),
      userInput: [{ type: "text", text: "问题", text_elements: [] }],
      submittedAt: 1,
    });
    const completed = {
      ...turn("turn-1", [
        userMessage("user-1", "问题"),
        { type: "agentMessage", id: "agent-1", text: "答案", phase: null, moderation: null, memoryCitation: null, questions: null, delivery: null },
      ]),
      status: "completed",
      startedAt: 1,
      completedAt: 2,
    } as Turn;

    const state = agentSessionReducer(submitted, {
      type: "turnCompleted",
      notification: { threadId: "thread-1", turn: completed },
      completedAt: 2,
    });

    expect(state.turns).toEqual([completed]);
  });

  it("keeps the optimistic user message when completion omits it", () => {
    const submitted = agentSessionReducer(initialAgentSessionState, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-1"),
      userInput: [{ type: "text", text: "不能丢失的问题", text_elements: [] }],
      submittedAt: 1,
    });
    const completed = {
      ...turn("turn-1", [
        { type: "agentMessage", id: "agent-1", text: "答案", phase: null, moderation: null, memoryCitation: null, questions: null, delivery: null },
      ]),
      status: "completed",
      completedAt: 2,
    } as Turn;

    const state = agentSessionReducer(submitted, {
      type: "turnCompleted",
      notification: { threadId: "thread-1", turn: completed },
      completedAt: 2,
    });

    expect(state.turns[0].items.map((item) => item.type)).toEqual(["userMessage", "agentMessage"]);
  });

  it("drops streaming-only items when a full completed turn omits them", () => {
    const command: ThreadItem = {
      type: "commandExecution",
      id: "command-stale",
      pluginId: null,
      scriptPath: null,
      command: "pnpm test",
      cwd: "C:\\work",
      processId: "123",
      source: "agent",
      status: "inProgress",
      commandActions: [],
      aggregatedOutput: null,
      exitCode: null,
      durationMs: null,
    };
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([turn("turn-1", [command])]),
    });
    const completed = {
      ...turn("turn-1", [
        { type: "agentMessage", id: "agent-1", text: "答案", phase: "final_answer", moderation: null, memoryCitation: null, questions: null, delivery: null },
      ]),
      status: "completed",
      completedAt: 2,
    } as Turn;

    const state = agentSessionReducer(loaded, {
      type: "turnCompleted",
      notification: { threadId: "thread-1", turn: completed },
      completedAt: 2,
    });

    expect(state.turns[0]).toEqual(completed);
  });

  it("accumulates command output and the latest turn diff", () => {
    const command: ThreadItem = {
      type: "commandExecution",
      id: "command-1",
      pluginId: null,
      scriptPath: null,
      command: "pnpm test",
      cwd: "C:\\work",
      processId: null,
      source: "agent",
      status: "inProgress",
      commandActions: [],
      aggregatedOutput: null,
      exitCode: null,
      durationMs: null,
    };
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([turn("turn-1", [command])]),
    });
    const streamed = agentSessionReducer(loaded, {
      type: "commandDelta",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "command-1",
        delta: "16 tests passed",
      },
    });
    const state = agentSessionReducer(streamed, {
      type: "turnDiffUpdated",
      notification: { threadId: "thread-1", turnId: "turn-1", diff: "+new line" },
    });

    expect(state.turns[0].items[0]).toEqual({ ...command, aggregatedOutput: "16 tests passed" });
    expect(state.diffsByTurnId).toEqual({ "turn-1": "+new line" });
  });

  it("reconstructs historical diffs from persisted file change items", () => {
    const fileChange: ThreadItem = {
      type: "fileChange",
      id: "change-1",
      status: "completed",
      changes: [{ path: "src/App.tsx", kind: { type: "update", move_path: null }, diff: "+updated" }],
    };

    const state = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([turn("turn-1", [fileChange])]),
    });

    expect(state.diffsByTurnId["turn-1"]).toContain("diff --git a/src/App.tsx b/src/App.tsx");
    expect(state.diffsByTurnId["turn-1"]).toContain("+updated");
  });

  it("keeps the latest app-server token usage for the active session", () => {
    const tokenUsage = {
      total: {
        totalTokens: 180_000,
        inputTokens: 170_000,
        cachedInputTokens: 90_000,
        cacheWriteInputTokens: 0,
        outputTokens: 10_000,
        reasoningOutputTokens: 4_000,
      },
      last: {
        totalTokens: 64_000,
        inputTokens: 60_000,
        cachedInputTokens: 30_000,
        cacheWriteInputTokens: 0,
        outputTokens: 4_000,
        reasoningOutputTokens: 1_500,
      },
      modelContextWindow: 128_000,
    };

    const state = agentSessionReducer(initialAgentSessionState, {
      type: "tokenUsageUpdated",
      notification: { threadId: "thread-1", turnId: "turn-1", tokenUsage },
    });

    expect(state.tokenUsage).toEqual(tokenUsage);
  });

  it("keeps only the latest 200 turns and reconstructs diffs for visible history", () => {
    const turns = Array.from({ length: 205 }, (_, index) => turn(`turn-${index}`, [{
      type: "fileChange",
      id: `change-${index}`,
      status: "completed",
      changes: [{ path: `src/${index}.ts`, kind: { type: "update", move_path: null }, diff: `+${index}` }],
    }]));

    const state = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread(turns),
    });

    expect(state.turns).toHaveLength(200);
    expect(state.turns[0].id).toBe("turn-5");
    expect(Object.keys(state.diffsByTurnId)).toHaveLength(200);
    expect(state.diffsByTurnId["turn-0"]).toBeUndefined();
    expect(state.diffsByTurnId["turn-204"]).toContain("+204");
  });

  it("removes diff and plan entries when their turn leaves visible history", () => {
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread(Array.from({ length: 200 }, (_, index) => turn(`turn-${index}`))),
    });
    const withDiff = agentSessionReducer(loaded, {
      type: "turnDiffUpdated",
      notification: { threadId: "thread-1", turnId: "turn-0", diff: "+old" },
    });
    const withPlan = agentSessionReducer(withDiff, {
      type: "turnPlanUpdated",
      notification: {
        threadId: "thread-1",
        turnId: "turn-0",
        explanation: null,
        plan: [],
      },
    });

    const state = agentSessionReducer(withPlan, {
      type: "turnSubmitted",
      clientId: "initial",
      turn: turn("turn-200"),
      userInput: [{ type: "text", text: "下一问", text_elements: [] }],
      submittedAt: 1,
    });

    expect(state.turns).toHaveLength(200);
    expect(state.turns[0].id).toBe("turn-1");
    expect(state.diffsByTurnId).toEqual({});
    expect(state.plansByTurnId).toEqual({});
  });

  it("does not exceed the visible limit when an unknown turn streams an agent delta", () => {
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread(Array.from({ length: 200 }, (_, index) => turn(`turn-${index}`))),
    });

    const state = agentSessionReducer(loaded, {
      type: "agentDelta",
      notification: {
        threadId: "thread-1",
        turnId: "turn-200",
        itemId: "agent-200",
        delta: "新回复",
      },
    });

    expect(state.turns).toHaveLength(200);
    expect(state.turns[0].id).toBe("turn-1");
    expect(state.turns[199].items).toEqual([{
      type: "agentMessage",
      id: "agent-200",
      text: "新回复",
      phase: null,
      moderation: null, memoryCitation: null,
      questions: null, delivery: null,
    }]);
  });

  it("streams native plan deltas while tracking the active item lifecycle", () => {
    const planItem: ThreadItem = { type: "plan", id: "plan-1", text: "" };
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([turn("turn-1")]),
    });
    const started = agentSessionReducer(loaded, {
      type: "itemStarted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        item: planItem,
        startedAtMs: 1,
      },
    });
    const first = agentSessionReducer(started, {
      type: "planDelta",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "plan-1",
        delta: "先分析",
      },
    });
    const streamed = agentSessionReducer(first, {
      type: "planDelta",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "plan-1",
        delta: "再实施",
      },
    });

    expect(streamed.turns[0].items).toEqual([{ ...planItem, text: "先分析再实施" }]);
    expect(streamed.activeItemTurnIds).toEqual({ "plan-1": "turn-1" });

    const completed = agentSessionReducer(streamed, {
      type: "itemCompleted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        item: { ...planItem, text: "最终计划" },
        completedAtMs: 2,
      },
    });

    expect(completed.turns[0].items).toEqual([{ ...planItem, text: "最终计划" }]);
    expect(completed.activeItemTurnIds).toEqual({});
  });

  it("keeps native MCP progress only while its item is active", () => {
    const mcpItem: Extract<ThreadItem, { type: "mcpToolCall" }> = {
      type: "mcpToolCall",
      id: "mcp-1",
      server: "docs",
      tool: "search",
      status: "inProgress",
      arguments: { query: "Codex" },
      appContext: null,
      environmentId: null, mcpAppUi: null,
      pluginId: null,
      readOnlyHint: null,
      result: null,
      error: null,
      durationMs: null,
    };
    const started = agentSessionReducer(initialAgentSessionState, {
      type: "itemStarted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        item: mcpItem,
        startedAtMs: 1,
      },
    });
    const progress = agentSessionReducer(started, {
      type: "mcpProgress",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "mcp-1",
        message: "正在检索文档",
      },
    });

    expect(progress.mcpProgressByItemId["mcp-1"]?.message).toBe("正在检索文档");

    const completed = agentSessionReducer(progress, {
      type: "itemCompleted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        item: { ...mcpItem, status: "completed" },
        completedAtMs: 2,
      },
    });

    expect(completed.activeItemTurnIds).toEqual({});
    expect(completed.mcpProgressByItemId).toEqual({});
  });

  it("applies authoritative status only to the active thread", () => {
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread(),
    });
    const unchanged = agentSessionReducer(loaded, {
      type: "threadStatusChanged",
      threadId: "thread-other",
      status: { type: "active", activeFlags: [] },
    });
    const active = agentSessionReducer(unchanged, {
      type: "threadStatusChanged",
      threadId: "thread-1",
      status: { type: "active", activeFlags: [] },
    });

    expect(unchanged).toBe(loaded);
    expect(active.thread?.status).toEqual({ type: "active", activeFlags: [] });
  });

  it("updates authoritative settings and goals only for the loaded thread", () => {
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread(),
    });
    const threadSettings = {
      environments: null, disabledPluginIds: [] as string[],
      cwd: "C:\\work",
      approvalPolicy: "never",
      approvalsReviewer: "user",
      sandboxPolicy: { type: "dangerFullAccess" },
      activePermissionProfile: null,
      model: "gpt-test",
      modelProvider: "openai",
      serviceTier: null,
      effort: null,
      summary: null,
      collaborationMode: {
        mode: "default",
        settings: { model: "gpt-test", reasoning_effort: null, developer_instructions: null },
      },
      multiAgentMode: "explicitRequestOnly", personality: null,
    } as const;
    const unchanged = agentSessionReducer(loaded, {
      type: "threadSettingsUpdated",
      notification: { threadId: "thread-other", threadSettings },
    });
    const withSettings = agentSessionReducer(unchanged, {
      type: "threadSettingsUpdated",
      notification: { threadId: "thread-1", threadSettings },
    });
    const goal = {
      threadId: "thread-1",
      objective: "完成 P1",
      status: "active",
      tokenBudget: null,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: 1,
      updatedAt: 1,
    } as const;
    const withGoal = agentSessionReducer(withSettings, {
      type: "threadGoalUpdated",
      notification: { threadId: "thread-1", goal },
    });
    const cleared = agentSessionReducer(withGoal, { type: "threadGoalCleared", threadId: "thread-1" });

    expect(unchanged).toBe(loaded);
    expect(withSettings.threadSettings).toEqual(threadSettings);
    expect(withSettings.thread?.cwd).toBe("C:\\work");
    expect(withGoal.threadGoal).toEqual(goal);
    const refreshed = agentSessionReducer(withGoal, { type: "loadThread", thread: thread() });
    expect(refreshed.threadSettings).toBe(threadSettings);
    expect(refreshed.threadGoal).toBe(goal);
    const switched = agentSessionReducer(refreshed, { type: "loadThread", thread: { ...thread(), id: "thread-other" } });
    expect(switched.threadSettings).toBeNull();
    expect(switched.threadGoal).toBeNull();
    expect(cleared.threadGoal).toBeNull();
  });

  it("merges auto-review lifecycle and never stores terminal stdin", () => {
    const loaded = agentSessionReducer(initialAgentSessionState, {
      type: "loadThread",
      thread: thread([turn("turn-1")]),
    });
    const review = {
      status: "inProgress" as const,
      riskLevel: "medium" as const,
      userAuthorization: null,
      rationale: null,
    };
    const action = {
      type: "command" as const,
      source: "shell" as const,
      command: "pnpm test",
      cwd: "C:\\work",
    };
    const started = agentSessionReducer(loaded, {
      type: "autoApprovalReviewStarted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        startedAtMs: 100,
        reviewId: "review-1",
        targetItemId: "command-1",
        review,
        action,
      },
    });
    const repeatedStart = agentSessionReducer(started, {
      type: "autoApprovalReviewStarted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        startedAtMs: 100,
        reviewId: "review-1",
        targetItemId: "command-1",
        review,
        action,
      },
    });
    const completionNotification = {
      threadId: "thread-1",
      turnId: "turn-1",
      startedAtMs: 100,
      completedAtMs: 200,
      reviewId: "review-1",
      targetItemId: "command-1",
      decisionSource: "agent" as const,
      review: { ...review, status: "approved" as const },
      action,
    };
    const completed = agentSessionReducer(repeatedStart, {
      type: "autoApprovalReviewCompleted",
      notification: completionNotification,
    });
    const delayedStart = agentSessionReducer(completed, {
      type: "autoApprovalReviewStarted",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        startedAtMs: 100,
        reviewId: "review-1",
        targetItemId: "command-1",
        review,
        action,
      },
    });
    const terminal = agentSessionReducer(delayedStart, {
      type: "terminalInteraction",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "command-1",
        processId: "42",
        stdin: "super-secret\n",
      },
    });
    const emptyTerminal = agentSessionReducer(terminal, {
      type: "terminalInteraction",
      notification: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "command-1",
        processId: "42",
        stdin: "",
      },
    });

    expect(terminal.processEventsByTurnId["turn-1"]).toMatchObject([
      { kind: "autoApprovalReview", reviewId: "review-1", status: "completed", reviewStatus: "approved" },
      { kind: "terminalInteraction", itemId: "command-1", processId: "42", stdinLength: 13 },
    ]);
    const completionWithoutStart = agentSessionReducer(loaded, {
      type: "autoApprovalReviewCompleted",
      notification: completionNotification,
    });
    expect(repeatedStart.processEventsByTurnId["turn-1"]).toHaveLength(1);
    expect(delayedStart.processEventsByTurnId).toBe(completed.processEventsByTurnId);
    expect(delayedStart.processEventsByTurnId["turn-1"]).toMatchObject([
      { kind: "autoApprovalReview", reviewId: "review-1", status: "completed" },
    ]);
    expect(completionWithoutStart.processEventsByTurnId["turn-1"]).toMatchObject([
      { kind: "autoApprovalReview", reviewId: "review-1", status: "completed" },
    ]);
    expect(JSON.stringify(terminal.processEventsByTurnId)).not.toContain("super-secret");
    expect(emptyTerminal).toBe(terminal);
  });
});
