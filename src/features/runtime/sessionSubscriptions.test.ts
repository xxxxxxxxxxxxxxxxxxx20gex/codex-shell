import { describe, expect, it, vi } from "vitest";
import { ServerInteractionStore } from "../interactions/serverInteractionStore";
import { AppServerClient } from "./appServerClient";
import { FakeTransport } from "./appServerClientTestSupport";
import { subscribeToSessionEvents } from "./sessionSubscriptions";
import type { AgentSessionAction } from "./sessionState";
import { watchActivity } from "../../plugins/workspaceActivity";

type Handlers = Parameters<typeof subscribeToSessionEvents>[1];

function handlers(overrides: Partial<Handlers> = {}): Handlers {
  return {
    currentThreadId: () => "thread-active",
    dispatch: () => undefined,
    onTurnStarted: () => undefined,
    onTurnCompleted: () => undefined,
    onError: () => undefined,
    onThreadName: () => undefined,
    onReadStateChanged: () => undefined,
    onSectionChanged: () => undefined,
    onThreadSettings: () => undefined,
    onThreadGoalUpdated: () => undefined,
    onThreadGoalCleared: () => undefined,
    onThreadStarted: () => undefined,
    onThreadStatus: () => undefined,
    onThreadArchived: () => undefined,
    onThreadDeleted: () => undefined,
    onThreadUnarchived: () => undefined,
    onThreadClosed: () => undefined,
    onThreadReverted: () => undefined,
    onServerRequestResolved: () => undefined,
    onWarning: () => undefined,
    onGuardianWarning: () => undefined,
    onConfigWarning: () => undefined,
    onDeprecation: () => undefined,
    onWorldWritableWarning: () => undefined,
    onSandboxSetupCompleted: () => undefined,
    onModelRerouted: () => undefined,
    onModelVerification: () => undefined,
    onModelSafetyBuffering: () => undefined,
    onMcpOauthLoginCompleted: () => undefined,
    onMcpServerStatusUpdated: () => undefined,
    onStopped: () => undefined,
    onRuntimeLog: () => undefined,
    onProtocolError: () => undefined,
    requestInteraction: async () => ({ decision: "decline" }),
    ...overrides,
  };
}

describe("session subscriptions", () => {
  it("emits only work cues for relevant foreground starts without item content", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const dispose = subscribeToSessionEvents(client, handlers());
    const receive = vi.fn();
    const stop = watchActivity(["considering", "producing"], receive);
    for (const type of ["reasoning", "webSearch", "commandExecution", "fileChange", "agentMessage", "userMessage"]) {
      const params = { threadId: "thread-active", turnId: "t", item: { type, text: "private" } };
      transport.emit({ method: "item/started", params: { ...params, threadId: "background" } });
      transport.emit({ method: "item/started", params });
      transport.emit({ method: "item/completed", params });
    }
    stop(); dispose();
    expect(receive.mock.calls).toEqual([["considering"], ["considering"], ["producing"], ["producing"], ["producing"]]);
  });

  it("reports only confirmed workspace actions without forwarding content or background turns", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const dispose = subscribeToSessionEvents(client, handlers());
    const receive = vi.fn();
    const stop = watchActivity(["messageAccepted", "turnCompleted", "undo", "threadDeleted", "threadArchived", "turnInterrupted", "turnFailed"], receive);
    const threadId = "thread-active";
    const params = { threadId, turnId: "t", item: { type: "userMessage", content: ["private"] } };
    transport.emit({ method: "item/started", params });
    transport.emit({ method: "item/completed", params: { ...params, threadId: "other" } });
    transport.emit({ method: "item/completed", params: { ...params, item: { type: "agentMessage" } } });
    for (const status of ["interrupted", "failed"]) {
      transport.emit({ method: "turn/completed", params: { threadId, turn: { status } } });
    }
    transport.emit({ method: "turn/completed", params: { threadId: "other", turn: { status: "completed" } } });
    transport.emit({ method: "thread/archived", params: { threadId } });
    transport.emit({ method: "thread/reverted", params: { threadId: "other" } });
    transport.emit({ method: "item/completed", params });
    transport.emit({ method: "turn/completed", params: { threadId, turn: { status: "completed" } } });
    transport.emit({ method: "thread/reverted", params: { threadId } });
    transport.emit({ method: "thread/deleted", params: { threadId: "other" } });
    stop();
    transport.emit({ method: "item/completed", params });
    dispose();
    expect(receive.mock.calls).toEqual([["turnInterrupted"], ["turnFailed"], ["threadArchived"], ["messageAccepted"], ["turnCompleted"], ["undo"], ["threadDeleted"]]);
  });

  it("receives background read receipts only while subscribed", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const onReadStateChanged = vi.fn();
    const onSectionChanged = vi.fn();
    const dispose = subscribeToSessionEvents(client, handlers({ onReadStateChanged, onSectionChanged }));
    const section = { threadId: "other", sectionId: null };
    transport.emit({ method: "thread/section/changed", params: section });
    const params = { threadId: "other", readState: { firstUnread: null, revision: "v2" } };
    transport.emit({ method: "thread/readState/changed", params });
    dispose();
    transport.emit({ method: "thread/section/changed", params: section });
    expect(onSectionChanged).toHaveBeenCalledExactlyOnceWith(section);
    transport.emit({ method: "thread/readState/changed", params });
    expect(onReadStateChanged).toHaveBeenCalledExactlyOnceWith(params);
  });

  it("consumes canonical compaction items without the deprecated notification", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const subscribe = vi.spyOn(client, "onNotification");
    const dispatch = vi.fn();
    const dispose = subscribeToSessionEvents(client, handlers({ dispatch }));
    expect(subscribe.mock.calls.some(([method]) => method === "thread/compacted")).toBe(false);
    const notification = { threadId: "thread-active", turnId: "turn-1", item: { type: "contextCompaction", id: "compact-1" } };
    transport.emit({ method: "item/started", params: notification });
    transport.emit({ method: "item/completed", params: notification });
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "itemCompleted", notification });
    dispose();
    transport.emit({ method: "item/completed", params: notification });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("routes activity notifications only to the active thread", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const actions: AgentSessionAction[] = [];
    const startedThreads: string[] = [];
    const completedThreads: string[] = [];
    const lifecycleEvents: string[] = [];
    const warnings: string[] = [];
    await client.start();
    const dispose = subscribeToSessionEvents(client, handlers({
      dispatch: (action) => actions.push(action),
      onTurnStarted: (notification) => startedThreads.push(notification.threadId),
      onTurnCompleted: (notification) => completedThreads.push(notification.threadId),
      onThreadStatus: (notification) => lifecycleEvents.push(
        `status:${notification.threadId}:${notification.status.type}`,
      ),
      onGuardianWarning: (notification) => warnings.push(notification.message),
      onMcpServerStatusUpdated: (notification) => lifecycleEvents.push(
        `mcp:${notification.name}:${notification.status}`,
      ),
    }));

    transport.emit({
      method: "turn/diff/updated",
      params: { threadId: "thread-other", turnId: "turn-1", diff: "ignored" },
    });
    transport.emit({
      method: "turn/diff/updated",
      params: { threadId: "thread-active", turnId: "turn-1", diff: "+kept" },
    });
    transport.emit({
      method: "turn/started",
      params: {
        threadId: "thread-background",
        turn: {
          id: "turn-background",
          items: [],
          itemsView: "full",
          status: "inProgress",
          error: null,
          startedAt: 1,
          completedAt: null,
          durationMs: null,
        },
      },
    });
    transport.emit({
      method: "turn/completed",
      params: {
        threadId: "thread-background",
        turn: {
          id: "turn-background",
          items: [],
          itemsView: "full",
          status: "completed",
          error: null,
          startedAt: 1,
          completedAt: 2,
          durationMs: 1000,
        },
      },
    });
    transport.emit({
      method: "thread/status/changed",
      params: { threadId: "thread-background", status: { type: "idle" } },
    });
    transport.emit({
      method: "guardianWarning",
      params: { threadId: "thread-background", message: "review required" },
    });
    transport.emit({
      method: "mcpServer/startupStatus/updated",
      params: {
        threadId: null,
        name: "docs",
        status: "ready",
        error: null,
        failureReason: null,
      },
    });

    expect(actions).toEqual([{
      type: "turnDiffUpdated",
      notification: { threadId: "thread-active", turnId: "turn-1", diff: "+kept" },
    }]);
    expect(startedThreads).toEqual(["thread-background"]);
    expect(completedThreads).toEqual(["thread-background"]);
    expect(lifecycleEvents).toEqual(["status:thread-background:idle", "mcp:docs:ready"]);
    expect(warnings).toEqual(["review required"]);
    dispose();
  });

  it("subscribes to thread reverts so an external rollback can refresh the session", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const reverted = vi.fn();
    const dispose = subscribeToSessionEvents(client, handlers({ onThreadReverted: reverted }));
    transport.emit({ method: "thread/reverted", params: { threadId: "thread-active" } });
    expect(reverted).toHaveBeenCalledWith({ threadId: "thread-active" });
    dispose();
  });

  it("routes real reverse request ids and dismisses server-resolved interactions", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const store = new ServerInteractionStore();
    await client.start();
    const dispose = subscribeToSessionEvents(client, handlers({
      currentThreadId: () => "thread-1",
      onServerRequestResolved: (notification) => store.dismiss(notification.requestId),
      requestInteraction: store.request,
    }));

    transport.emit({
      id: "server-input-1",
      method: "item/tool/requestUserInput",
      params: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "item-1",
        questions: [],
        autoResolutionMs: null,
      },
    });
    await vi.waitFor(() => expect(store.getSnapshot()).toMatchObject([
      { kind: "userInput", requestId: "server-input-1" },
    ]));

    transport.emit({
      method: "serverRequest/resolved",
      params: { threadId: "thread-1", requestId: "server-input-1" },
    });
    await vi.waitFor(() => expect(store.getSnapshot()).toEqual([]));
    expect(transport.sent.some((message) => message.id === "server-input-1")).toBe(false);

    dispose();
    store.dispose();
  });

  it("consumes authoritative thread state and active-thread process notifications", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const actions: AgentSessionAction[] = [];
    const settingsThreads: string[] = [];
    const goalEvents: string[] = [];
    await client.start();
    const dispose = subscribeToSessionEvents(client, handlers({
      dispatch: (action) => actions.push(action),
      onThreadSettings: (notification) => settingsThreads.push(notification.threadId),
      onThreadGoalUpdated: (notification) => goalEvents.push(`updated:${notification.threadId}`),
      onThreadGoalCleared: (notification) => goalEvents.push(`cleared:${notification.threadId}`),
    }));

    transport.emit({ method: "thread/settings/updated", params: { threadId: "thread-background", threadSettings: {} } });
    transport.emit({ method: "thread/goal/updated", params: { threadId: "thread-active", turnId: null, goal: {} } });
    transport.emit({ method: "thread/goal/cleared", params: { threadId: "thread-active" } });
    const reviewStarted = {
      threadId: "thread-active",
      turnId: "turn-1",
      reviewId: "review-1",
      startedAtMs: 100,
      targetItemId: "command-1",
      review: {},
      action: {},
    };
    const reviewCompleted = { ...reviewStarted, completedAtMs: 200, decisionSource: "agent" };
    transport.emit({ method: "item/autoApprovalReview/started", params: reviewStarted });
    transport.emit({ method: "item/autoApprovalReview/completed", params: reviewCompleted });
    transport.emit({
      method: "item/commandExecution/terminalInteraction",
      params: { threadId: "thread-other", turnId: "turn-1", itemId: "command-1", processId: "42", stdin: "ignored" },
    });
    transport.emit({
      method: "item/commandExecution/terminalInteraction",
      params: { threadId: "thread-active", turnId: "turn-1", itemId: "command-1", processId: "42", stdin: "secret" },
    });

    expect(settingsThreads).toEqual(["thread-background"]);
    expect(goalEvents).toEqual(["updated:thread-active", "cleared:thread-active"]);
    expect(actions).toEqual([
      { type: "autoApprovalReviewStarted", notification: reviewStarted },
      { type: "autoApprovalReviewCompleted", notification: reviewCompleted },
      {
        type: "terminalInteraction",
        notification: {
          threadId: "thread-active",
          turnId: "turn-1",
          itemId: "command-1",
          processId: "42",
          stdin: "secret",
        },
      },
    ]);
    dispose();
  });

  it("isolates side-chat deltas while preserving global turn lifecycle tracking", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const mainActions: AgentSessionAction[] = [];
    const sideActions: AgentSessionAction[] = [];
    const globalStarted: string[] = [];
    const sideStarted: string[] = [];
    await client.start();
    const dispose = subscribeToSessionEvents(client, handlers({
      dispatch: (action) => mainActions.push(action),
      onTurnStarted: (notification) => globalStarted.push(notification.threadId),
      sideChat: {
        ownsThread: (threadId) => ["thread-side", "thread-hidden"].includes(threadId),
        dispatch: (_threadId, action) => sideActions.push(action),
        onTurnStarted: (notification) => sideStarted.push(notification.threadId),
        onTurnCompleted: () => undefined,
        onError: () => undefined,
      },
    }));

    transport.emit({
      method: "item/agentMessage/delta",
      params: { threadId: "thread-side", turnId: "turn-side", itemId: "message-side", delta: "side" },
    });
    transport.emit({
      method: "item/agentMessage/delta",
      params: { threadId: "thread-active", turnId: "turn-main", itemId: "message-main", delta: "main" },
    });
    transport.emit({
      method: "turn/started",
      params: {
        threadId: "thread-side",
        turn: {
          id: "turn-side",
          items: [],
          itemsView: "full",
          status: "inProgress",
          error: null,
          startedAt: 1,
          completedAt: null,
          durationMs: null,
        },
      },
    });

    expect(mainActions).toEqual([{
      type: "agentDelta",
      notification: { threadId: "thread-active", turnId: "turn-main", itemId: "message-main", delta: "main" },
    }]);
    expect(sideActions).toEqual([{
      type: "agentDelta",
      notification: { threadId: "thread-side", turnId: "turn-side", itemId: "message-side", delta: "side" },
    }]);
    transport.emit({
      method: "item/agentMessage/delta",
      params: { threadId: "thread-hidden", turnId: "hidden-turn", itemId: "hidden-message", delta: "background" },
    });
    expect(sideActions[sideActions.length - 1]).toEqual({ type: "agentDelta", notification: {
      threadId: "thread-hidden", turnId: "hidden-turn", itemId: "hidden-message", delta: "background",
    } });
    const count = sideActions.length;
    transport.emit({ method: "item/agentMessage/delta", params: {
      threadId: "unowned", turnId: "other", itemId: "other", delta: "ignored",
    } });
    expect(sideActions).toHaveLength(count);
    expect(globalStarted).toEqual(["thread-side"]);
    expect(sideStarted).toEqual(["thread-side"]);
    dispose();
  });
});
