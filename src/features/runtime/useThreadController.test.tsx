// @vitest-environment happy-dom

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { ThreadQueueListResponse } from "../../generated/app-server/v2/ThreadQueueListResponse";
import type { ApprovalReviewerMode, PermissionMode } from "../approvals/permissionModes";
import type { AppServerClient } from "./appServerClient";
import { useThreadController } from "./useThreadController";

function turn(id: string, status: Turn["status"] = "inProgress"): Turn {
  return {
    id,
    items: [],
    clientTurnId: null, rootTurnId: null, itemsView: "full",
    status,
    error: null,
    startedAt: 1,
    completedAt: status === "completed" ? 2 : null,
    durationMs: status === "completed" ? 1 : null,
  };
}

function thread(id: string, overrides: Partial<Thread> = {}): Thread {
  return {
    id,
    environments: null,
    sessionId: id,
    attachedToThreadId: null, daybreakProgramPropagationEnrolled: null, forkedFromId: null,
    parentThreadId: null,
    preview: id,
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
    updatedAt: 1,
    recencyAt: 1,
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
    turns: [],
    ...overrides,
  };
}

function setup() {
  const threads = new Map([
    ["thread-a", thread("thread-a")],
    ["thread-b", thread("thread-b")],
  ]);
  const running = new Set<string>();
  threads.set("thread-fork", thread("thread-fork", { forkedFromId: "thread-a", turns: [turn("turn-previous", "completed")] }));
  const nativeQueues = new Map<string, ThreadQueueListResponse["data"]>();
  const client = {
    deleteThread: vi.fn(async () => ({})),
    listQueuedSubmissions: vi.fn(async ({ threadId }: { threadId: string }): Promise<ThreadQueueListResponse> => ({ data: nativeQueues.get(threadId) ?? [], nextCursor: null })),
    addQueuedSubmission: vi.fn(async (params: import("../../generated/app-server/v2/ThreadQueueAddParams").ThreadQueueAddParams) => {
      const queuedSubmission = { id: "server-" + params.clientUserMessageId, responsesapiClientMetadata: null, clientUserMessageId: params.clientUserMessageId, input: params.input };
      nativeQueues.set(params.threadId, [...(nativeQueues.get(params.threadId) ?? []), queuedSubmission]);
      return { queuedSubmission };
    }),
    deleteQueuedSubmission: vi.fn(async ({ threadId, queuedSubmissionId }: { threadId: string; queuedSubmissionId: string }) => {
      nativeQueues.set(threadId, (nativeQueues.get(threadId) ?? []).filter((item) => item.id !== queuedSubmissionId));
      return { deleted: true };
    }),
    startQueuedSubmission: vi.fn(async () => ({ turn: turn("native-turn") })),
    listThreads: vi.fn(async () => ({ data: [...threads.values()], nextCursor: null })),
    readThread: vi.fn(async ({ threadId }: { threadId: string }) => ({ thread: threads.get(threadId)! })),
    readThreadWithHistory: vi.fn(async (threadId: string) => ({ thread: threads.get(threadId)! })),
    listThreadTurns: vi.fn(async () => ({ data: [turn("last", "completed")], nextCursor: null, backwardsCursor: null })),
    revertThread: vi.fn(async () => ({ thread: thread("thread-a"), turnsBackwardsCursor: "retained", itemsBackwardsCursor: null })),
    hydrateThreadHistory: vi.fn(async (value: Thread) => ({ thread: value })),
    resumeThread: vi.fn(async ({ threadId }: { threadId: string }) => ({
      thread: threads.get(threadId)!, initialTurnsPage: { data: [] as Turn[], nextCursor: null },
      activePermissionProfile: { id: ":read-only", extends: null }, sandbox: { type: "readOnly", networkAccess: false },
      approvalPolicy: "on-request", approvalsReviewer: "user",
    })),
    updateThreadSettings: vi.fn(async () => ({})),
    unsubscribeThread: vi.fn(async () => ({})),
    startThread: vi.fn(async ({ permissions, approvalPolicy }: { permissions: string; approvalPolicy: string }) => ({
      thread: thread("thread-new"), activePermissionProfile: { id: permissions, extends: null }, approvalPolicy,
    })),
    forkThread: vi.fn(async ({ threadId, lastTurnId }: { threadId: string; lastTurnId?: string }) => ({
      thread: thread("thread-fork", {
        forkedFromId: threadId,
        turns: lastTurnId ? [turn(lastTurnId, "completed")] : [],
      }),
    })),
    startTurn: vi.fn(async (params: unknown, collaboration?: unknown) => {
      void params;
      void collaboration;
      return { turn: turn("turn-a") };
    }),
    steerTurn: vi.fn(async () => ({ turnId: "turn-a" })),
    startReview: vi.fn(async ({ threadId }: { threadId: string }) => ({
      reviewThreadId: threadId,
      turn: {
        ...turn("review-turn"),
        items: [{
          type: "userMessage" as const,
          id: "review-target",
          clientId: null,
          content: [{ type: "text" as const, text: "审查未提交更改", text_elements: [] }],
        }],
      },
    })),
  };
  const dispatch = vi.fn();
  const runningTurns = new Map<string, {
    turnId: string | null;
    kind: "regular" | "review" | "compact" | "unknown";
    activeFlags: [];
  }>();
  const markThreadRunning = vi.fn((
    threadId: string,
    turnId: string | null,
    kind: "regular" | "review" | "compact" | "unknown",
  ) => {
    running.add(threadId);
    runningTurns.set(threadId, { turnId, kind, activeFlags: [] });
  });
  const markThreadStopped = vi.fn((threadId: string) => {
    running.delete(threadId);
    runningTurns.delete(threadId);
  });
  const props = {
    clientRef: { current: client as unknown as AppServerClient },
    ensureConnected: vi.fn(async () => client as unknown as AppServerClient),
    settings: {
      baseUrl: "https://example.test/v1",
      modelId: "gpt-test",
      reasoningEffort: "none" as const,
      reasoningSummary: "auto" as const,
      verbosity: "low" as const,
      serviceTier: "default" as const,
    },
    personalization: {
      smartTitles: true,
      uiAnimations: true,
      customInstructions: "",
      theme: "dark" as const,
      contentWidth: "standard" as const,
    },
    permissionMode: "workspace" as PermissionMode,
    approvalReviewer: "user" as ApprovalReviewerMode,
    projectCwd: "C:\\work",
    dispatch,
    submitting: false,
    setSubmitting: vi.fn(),
    setError: vi.fn(),
    markThreadRunning,
    markThreadStopped,
    markThreadStatus: vi.fn(),
    getRunningTurn: vi.fn((threadId: string) => runningTurns.get(threadId)),
    isThreadRunning: vi.fn((threadId: string) => running.has(threadId)),
  };
  return { client, dispatch, props, running, runningTurns };
}

describe("useThreadController", () => {
  it("never starts a new chat in the process directory if the workspace is unavailable", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController({ ...props, projectCwd: null }));
    await act(async () => { expect(await result.current.send("draft")).toBe(false); });
    expect(client.startThread).not.toHaveBeenCalled();
    expect(props.setError).toHaveBeenCalledWith(expect.stringContaining("工作目录"));
    await act(async () => { await result.current.openThread("thread-a"); });
    await act(async () => { expect(await result.current.send("continue")).toBe(true); });
    expect(client.startThread).not.toHaveBeenCalled();
  });

  it("does not revive a completed turn when turn/start returns late", async () => {
    const { client, props, running } = setup();
    const { result } = renderHook(() => useThreadController(props));
    client.startTurn.mockImplementationOnce(async () => {
      result.current.onTurnCompleted({ threadId: "thread-new", turn: turn("fast", "completed") });
      return { turn: turn("fast") };
    });
    await act(async () => { expect(await result.current.send("fast")).toBe(true); });
    expect(running.has("thread-new")).toBe(false);
  });

  it("rolls back exactly the failed optimistic submission", async () => {
    const { client, props, dispatch } = setup();
    const { result } = renderHook(() => useThreadController(props));
    client.startTurn.mockRejectedValueOnce(new Error("rejected"));
    await act(async () => { expect(await result.current.send("failed")).toBe(false); });
    const { clientUserMessageId } = client.startTurn.mock.calls[0][0] as { clientUserMessageId: string };
    expect(clientUserMessageId).toEqual(expect.any(String));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "optimisticTurnSubmitted", clientId: clientUserMessageId }));
    expect(dispatch).toHaveBeenCalledWith({ type: "turnSubmissionFailed", clientId: clientUserMessageId });
  });

  it("shows steering before the RPC resolves and removes the placeholder on rejection", async () => {
    const { client, props, dispatch } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); await result.current.send("initial"); });
    let reject!: (error: Error) => void;
    client.steerTurn.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.steer("follow up"); });
    const action = dispatch.mock.calls.map(([value]) => value).find((value) => value.type === "optimisticSteer");
    expect(action).toMatchObject({ threadId: "thread-a", turnId: "turn-a", clientId: expect.any(String) });
    await waitFor(() => expect(client.steerTurn).toHaveBeenCalled());
    expect(client.steerTurn).toHaveBeenCalledWith(expect.objectContaining({ clientUserMessageId: action.clientId }));
    await act(async () => { reject(new Error("rejected")); expect(await pending).toBe(false); });
    expect(dispatch).toHaveBeenCalledWith({ type: "steerFailed", threadId: "thread-a", clientId: action.clientId });
    expect(props.setError).toHaveBeenCalledWith("rejected");
  });
  it("does not release a side-chat subscription when its turn completes", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => {
      result.current.onThreadStarted({ thread: thread("side", { ephemeral: true, threadSource: "xizhou-side-chat" }) });
      result.current.onTurnCompleted({ threadId: "side", turn: turn("side-turn", "completed") });
    });
    expect(client.unsubscribeThread).not.toHaveBeenCalled();
  });
  it("blocks thread switching while a queue cancellation is awaiting Core", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); await result.current.send("start"); result.current.queue("pending"); });
    const id = result.current.queuedTurns[0].id;
    expect(result.current.hasQueuedTurns).toBe(true);
    let finish!: () => void;
    const remove = client.deleteQueuedSubmission.getMockImplementation()!;
    client.deleteQueuedSubmission.mockImplementationOnce(async (params) => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return remove(params);
    });
    let cancel!: Promise<void>;
    act(() => { cancel = result.current.removeQueued(id); });
    await waitFor(() => expect(finish).toBeDefined());
    await act(async () => { expect(await result.current.openThread("thread-b")).toBe(false); });
    expect(result.current.currentThreadId()).toBe("thread-a");
    await act(async () => { finish(); await cancel; });
    expect(result.current.hasQueuedTurns).toBe(false);
    await act(async () => { expect(await result.current.openThread("thread-b")).toBe(true); });
  });

  it("reverts the last turn through Core and reloads retained paginated history", async () => {
    const { client, props, dispatch } = setup();
    const last = turn("last", "completed");
    last.items = [{ type: "userMessage", id: "user-last", clientId: null, content: [{ type: "text", text: "replace", text_elements: [] }] }];
    client.listThreadTurns.mockResolvedValue({ data: [last], nextCursor: null, backwardsCursor: null });
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); });
    const retained = thread("thread-a", { turns: [turn("retained", "completed")] });
    client.hydrateThreadHistory.mockResolvedValueOnce({ thread: retained });
    await act(async () => { await result.current.revertLastMessage("thread-a", "last"); });
    expect(client.revertThread).toHaveBeenCalledWith({ threadId: "thread-a", beforeTurnId: "last" });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "loadThread", thread: retained });
    expect(client.hydrateThreadHistory.mock.invocationCallOrder[0]).toBeGreaterThan(client.revertThread.mock.invocationCallOrder[0]);
    expect(props.setSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("does not retry a failed revert through a removed RPC or clear displayed history", async () => {
    const { client, props, dispatch } = setup();
    const last = turn("last", "completed");
    last.items = [{ type: "userMessage", id: "user-last", clientId: null, content: [] }];
    client.listThreadTurns.mockResolvedValue({ data: [last], nextCursor: null, backwardsCursor: null });
    client.revertThread.mockRejectedValueOnce(new Error("Core revert failed"));
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); });
    dispatch.mockClear();
    await act(async () => { await expect(result.current.revertLastMessage("thread-a", "last")).rejects.toThrow("Core revert failed"); });
    expect(dispatch.mock.calls.some(([action]) => action.type === "loadThread")).toBe(false);
    expect(client.resumeThread).toHaveBeenCalledTimes(1);
    expect(props.setSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("keeps pagination transport failures visible instead of falling back to full history", async () => {
    const { client, props } = setup();
    client.resumeThread.mockRejectedValueOnce(new Error("connection lost"));
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { expect(await result.current.openThread("thread-a")).toBe(false); });
    expect(client.readThread).not.toHaveBeenCalled();
    expect(client.resumeThread).toHaveBeenCalledTimes(1);
    expect(props.setError).toHaveBeenCalledWith("connection lost");
  });
  it("coalesces notifications during a queue refresh and discards its stale result", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); });
    client.listQueuedSubmissions.mockClear();
    let resolveFirst!: (response: ThreadQueueListResponse) => void;
    client.listQueuedSubmissions.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    client.listQueuedSubmissions.mockResolvedValueOnce({ data: [{ id: "server-new", responsesapiClientMetadata: null, clientUserMessageId: "client-new", input: [{ type: "text", text: "latest", text_elements: [] }] }], nextCursor: null });
    act(() => result.current.onThreadQueueChanged({ threadId: "thread-a" }));
    await waitFor(() => expect(client.listQueuedSubmissions).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.onThreadQueueChanged({ threadId: "thread-a" });
      result.current.onThreadQueueChanged({ threadId: "thread-a" });
    });
    await act(async () => { resolveFirst({ data: [], nextCursor: null }); });
    expect(client.listQueuedSubmissions).toHaveBeenCalledTimes(2);
    expect(result.current.queuedTurns).toEqual([expect.objectContaining({ id: "client-new", text: "latest" })]);
  });

  it("releases queue refresh state after errors and ignores responses after reset", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); });
    client.listQueuedSubmissions.mockRejectedValueOnce(new Error("queue unavailable"));
    act(() => result.current.onThreadQueueChanged({ threadId: "thread-a" }));
    await waitFor(() => expect(props.setError).toHaveBeenCalledWith(expect.stringContaining("queue unavailable")));
    let resolvePending!: (response: ThreadQueueListResponse) => void;
    client.listQueuedSubmissions.mockImplementationOnce(() => new Promise((resolve) => { resolvePending = resolve; }));
    act(() => result.current.onThreadQueueChanged({ threadId: "thread-a" }));
    await waitFor(() => expect(resolvePending).toBeDefined());
    act(() => result.current.reset());
    await act(async () => {
      await result.current.openThread("thread-a");
      resolvePending({ data: [{ id: "stale", responsesapiClientMetadata: null, clientUserMessageId: "stale", input: [] }], nextCursor: null });
    });
    expect(result.current.queuedTurns).toEqual([]);
  });

  it("waits for persisted settings before loading Session history", async () => {
    const { client, props } = setup();
    const { rerender } = renderHook(({ settingsReady }) => useThreadController({ ...props, settingsReady }), {
      initialProps: { settingsReady: false },
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(client.listThreads).not.toHaveBeenCalled();

    rerender({ settingsReady: true });
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());
  });

  it("restores permissions with history once and never applies the previous draft to a resumed turn", async () => {
    const { client, props, dispatch } = setup();
    props.permissionMode = "full";
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => {
      await result.current.openThread("thread-a");
      expect(await result.current.send("continue")).toBe(true);
    });
    expect(client.resumeThread).toHaveBeenCalledExactlyOnceWith({ threadId: "thread-a", excludeTurns: true,
      initialTurnsPage: { sortDirection: "desc", itemsView: "full", limit: 200 } });
    expect(client.listThreadTurns).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "loadThread",
      permissions: expect.objectContaining({ activePermissionProfile: { id: ":read-only", extends: null } }) }));
    const params = client.startTurn.mock.calls[0][0];
    expect(params).toMatchObject({ threadId: "thread-a", summary: "auto", serviceTier: "default" });
    for (const key of ["permissions", "approvalPolicy", "approvalsReviewer", "sandboxPolicy"]) expect(params).not.toHaveProperty(key);
    expect(props.markThreadRunning).toHaveBeenCalledWith("thread-a", "turn-a", "regular");
  });
  it("continues the same Session after a runtime reset", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
    });
    act(() => result.current.reset());
    await act(async () => {
      await result.current.openThread("thread-a");
      expect(await result.current.send("continue with another model")).toBe(true);
    });

    expect(client.startThread).not.toHaveBeenCalled();
    expect(client.startTurn).toHaveBeenCalledWith(expect.objectContaining({
      threadId: "thread-a",
      model: "gpt-test",
    }), undefined);
  });

  it.each([["full", ":danger-full-access", "never"], ["read", ":read-only", "on-request"], ["workspace", ":workspace", "on-request"]] as const)("only sets %s on creation", async (mode, permissions, approvalPolicy) => {
    const { client, props } = setup();
    props.permissionMode = mode;
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { expect(await result.current.send("new")).toBe(true); });
    expect(client.startThread).toHaveBeenCalledWith(expect.objectContaining({ permissions, approvalPolicy, approvalsReviewer: "user" }));
    expect(client.startThread.mock.calls[0][0]).not.toHaveProperty("sandbox");
    expect(client.startTurn.mock.calls[0][0]).not.toHaveProperty("sandboxPolicy");
  });
  it("discards a resume result after runtime reset", async () => {
    const { client, dispatch, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    const response = await client.resumeThread({ threadId: "thread-a" });
    let finish!: (value: typeof response) => void;
    client.resumeThread.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    let pending!: Promise<boolean>;
    await act(async () => { pending = result.current.openThread("thread-a"); });
    await act(async () => { result.current.reset(); finish(response); expect(await pending).toBe(false); });
    expect(result.current.currentThreadId()).toBeNull();
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "loadThread" }));
  });

  it("stops before submitting input when Core returns a different permission profile", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    client.startThread.mockResolvedValueOnce({ thread: thread("unexpected"), activePermissionProfile: { id: ":danger-full-access", extends: null }, approvalPolicy: "never" });
    await act(async () => { expect(await result.current.send("keep draft")).toBe(false); });
    expect(client.startTurn).not.toHaveBeenCalled();
    expect(client.unsubscribeThread).toHaveBeenCalledWith({ threadId: "unexpected" });
    expect(result.current.currentThreadId()).toBeNull();
  });

  it("passes custom instructions only when creating a new Session", async () => {
    const { client, props } = setup();
    props.personalization = {
      smartTitles: true,
      uiAnimations: true,
      customInstructions: "Answer with the conclusion first.",
      theme: "dark",
      contentWidth: "standard",
    };
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      expect(await result.current.send("start personalized Session")).toBe(true);
    });

    expect(client.startThread).toHaveBeenCalledWith(expect.objectContaining({
      developerInstructions: expect.stringContaining("</xizhou_host_context>\n\nAnswer with the conclusion first."),
    }));
    expect(client.startTurn).toHaveBeenCalledWith(expect.not.objectContaining({
      developerInstructions: expect.anything(),
    }), undefined);
  });

  it("routes protected operations to automatic review without changing workspace access", async () => {
    const { client, props } = setup();
    props.permissionMode = "workspace";
    props.approvalReviewer = "auto_review";
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      expect(await result.current.send("edit the workspace")).toBe(true);
    });

    expect(client.startThread).toHaveBeenCalledWith(expect.objectContaining({
      approvalPolicy: "on-request", approvalsReviewer: "auto_review", permissions: ":workspace",
    }));
  });

  it("blocks sending during a permission change and keeps the confirmed state on rejection", async () => {
    const { client, props, dispatch } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => { await result.current.openThread("thread-a"); });
    dispatch.mockClear();
    client.updateThreadSettings.mockRejectedValueOnce(new Error("denied"));
    await act(async () => {
      const change = result.current.changePermissions({ permissions: ":workspace" });
      expect(await result.current.send("must wait")).toBe(false);
      await change;
    });
    expect(client.updateThreadSettings).toHaveBeenCalledWith({ threadId: "thread-a", permissions: ":workspace" });
    expect(props.setError).toHaveBeenCalledWith(expect.stringContaining("denied"));
    expect(dispatch).not.toHaveBeenCalled();
    expect(client.startTurn).not.toHaveBeenCalled();
  });
  it("keeps explicit same-Turn steering available", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
      await result.current.send("检查项目");
      expect(await result.current.steer("先检查测试")).toBe(true);
    });

    expect(client.steerTurn).toHaveBeenCalledWith(expect.objectContaining({
      threadId: "thread-a",
      expectedTurnId: "turn-a",
      input: [{ type: "text", text: "先检查测试", text_elements: [] }],
    }));
    expect(client.startTurn).toHaveBeenCalledTimes(1);
  });

  it("keeps a background running subscription until its Turn completes", async () => {
    const { client, props, running } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());
    await act(async () => {
      await result.current.openThread("thread-a");
      await result.current.send("run in background");
      await result.current.openThread("thread-b");
    });

    expect(running.has("thread-a")).toBe(true);
    expect(client.unsubscribeThread).not.toHaveBeenCalled();

    act(() => {
      result.current.onTurnCompleted({
        threadId: "thread-a",
        turn: turn("turn-a", "completed"),
      });
    });
    await waitFor(() => expect(client.unsubscribeThread).toHaveBeenCalledWith({ threadId: "thread-a" }));
  });

  it("keeps a completed Turn error in the timeline without duplicating its composer notice", async () => {
    const { props, dispatch } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await act(async () => result.current.openThread("thread-a"));
    const failedTurn: Turn = {
      ...turn("turn-a", "failed"),
      error: { message: "stream disconnected", codexErrorInfo: null, additionalDetails: null, misalignment: null },
    };

    act(() => result.current.onTurnCompleted({ threadId: "thread-a", turn: failedTurn }));

    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "turnCompleted", notification: { threadId: "thread-a", turn: failedTurn } }));
    const clearMatchingNotice = props.setError.mock.lastCall?.[0] as (current: string) => string;
    expect(clearMatchingNotice("stream disconnected")).toBe("");
    expect(clearMatchingNotice("项目目录同步失败")).toBe("项目目录同步失败");
  });

  it("queues follow-ups per Session and lets Core advance them without duplicate client turns", async () => {
    const { client, props } = setup();
    client.startTurn
      .mockResolvedValueOnce({ turn: turn("turn-a") })
      .mockResolvedValueOnce({ turn: turn("turn-b") })
      .mockResolvedValueOnce({ turn: turn("turn-a-next") })
      .mockResolvedValueOnce({ turn: turn("turn-b-next") });
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
      await result.current.send("杭州");
      expect(result.current.queue("上海")).toBe(true);
      await result.current.openThread("thread-b");
      await result.current.send("北京");
      expect(result.current.queue("广州")).toBe(true);
    });

    expect(client.startTurn).toHaveBeenCalledTimes(2);
    act(() => result.current.onTurnCompleted({
      threadId: "thread-a",
      turn: turn("turn-a", "completed"),
    }));
    act(() => result.current.onTurnCompleted({ threadId: "thread-b", turn: turn("turn-b", "completed") }));
    expect(client.startTurn).toHaveBeenCalledTimes(2);
    expect(client.addQueuedSubmission).toHaveBeenCalledTimes(2);
    expect(client.startQueuedSubmission).not.toHaveBeenCalled();
  });

  it("keeps queued messages after an interrupted Turn", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
      await result.current.send("杭州");
      expect(result.current.queue("上海")).toBe(true);
    });
    act(() => result.current.onTurnCompleted({
      threadId: "thread-a",
      turn: turn("turn-a", "interrupted"),
    }));

    await waitFor(() => expect(result.current.queuedTurns.map((input) => input.text)).toEqual(["上海"]));
    expect(client.startTurn).toHaveBeenCalledTimes(1);

    await act(async () => {
      expect(await result.current.resumeQueued()).toBe(true);
    });
    expect(client.startTurn).toHaveBeenCalledTimes(1);
    expect(client.startQueuedSubmission).toHaveBeenCalledWith({ threadId: "thread-a", queuedSubmissionId: expect.any(String) });
  });

  it("retains a known fork parent when a refresh page only returns the child", async () => {
    const { client, props } = setup();
    const parent = thread("parent");
    const child = thread("child", { forkedFromId: parent.id, sessionId: parent.sessionId });
    client.listThreads
      .mockResolvedValueOnce({ data: [child, parent], nextCursor: null })
      .mockResolvedValueOnce({ data: [child], nextCursor: null });
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(result.current.history.map((item) => item.id)).toEqual(["child", "parent"]));

    await act(async () => {
      await result.current.refreshHistory();
    });

    expect(result.current.history.map((item) => item.id)).toEqual(["child", "parent"]);
  });

  it("forks a Session through the selected completed Turn", async () => {
    const { client, props, dispatch, running } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
      running.add("thread-a");
      expect(await result.current.forkThread("thread-a", "turn-previous")).toBe(true);
    });

    expect(client.forkThread).toHaveBeenCalledWith({
      threadId: "thread-a",
      lastTurnId: "turn-previous",
      ephemeral: false,
      excludeTurns: true,
    });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "loadThread",
      thread: expect.objectContaining({ id: "thread-fork", forkedFromId: "thread-a" }),
    }));
  });

  it("serializes Session actions before React can publish the pending state", async () => {
    const { client, props } = setup();
    let resolveFork!: (value: { thread: Thread }) => void;
    client.forkThread.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFork = resolve;
    }));
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());
    await act(async () => result.current.openThread("thread-a"));

    let firstFork!: Promise<boolean>;
    let secondFork = true;
    let sendDuringFork = true;
    await act(async () => {
      firstFork = result.current.forkThread("thread-a", "turn-previous");
      secondFork = await result.current.forkThread("thread-a", "turn-other");
      sendDuringFork = await result.current.send("不应在分叉期间发送");
      await result.current.openThread("thread-b");
    });

    expect(secondFork).toBe(false);
    expect(sendDuringFork).toBe(false);
    expect(client.forkThread).toHaveBeenCalledTimes(1);
    expect(client.startTurn).not.toHaveBeenCalled();
    expect(client.readThread).not.toHaveBeenCalledWith({ threadId: "thread-b", includeTurns: true });

    await act(async () => {
      resolveFork({ thread: thread("thread-fork", { forkedFromId: "thread-a" }) });
      expect(await firstFork).toBe(true);
    });
  });

  it("ignores an obsolete fork response after the Session state is reset", async () => {
    const { client, props, dispatch } = setup();
    let resolveFork!: (value: { thread: Thread }) => void;
    client.forkThread.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFork = resolve;
    }));
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());
    await act(async () => result.current.openThread("thread-a"));
    dispatch.mockClear();

    let pendingFork!: Promise<boolean>;
    act(() => {
      pendingFork = result.current.forkThread("thread-a", "turn-previous");
    });
    await waitFor(() => expect(client.forkThread).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.reset();
    });
    await act(async () => {
      resolveFork({ thread: thread("stale-fork", { forkedFromId: "thread-a" }) });
      expect(await pendingFork).toBe(false);
    });

    expect(dispatch).toHaveBeenCalledWith({ type: "clear" });
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({
      type: "loadThread",
      thread: expect.objectContaining({ id: "stale-fork" }),
    }));
  });

  it("does not retain active branch ancestors in the archived view", async () => {
    const { client, props } = setup();
    const parent = thread("parent");
    const archivedChild = thread("archived-child", {
      forkedFromId: parent.id,
      sessionId: parent.sessionId,
    });
    client.listThreads
      .mockResolvedValueOnce({ data: [parent], nextCursor: null })
      .mockResolvedValueOnce({ data: [archivedChild], nextCursor: null });
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(result.current.history.map((item) => item.id)).toEqual(["parent"]));

    act(() => result.current.showArchivedHistory(true));
    await waitFor(() => expect(result.current.history.map((item) => item.id)).toEqual(["archived-child"]));
  });

  it("falls back to resume when a paginated rollout cannot be read with turns", async () => {
    const { client, props, dispatch } = setup();
    client.resumeThread.mockRejectedValueOnce(new Error("list_turns is not supported yet"));
    client.readThread.mockRejectedValueOnce(new Error(
      "paginated threads do not support thread/read(includeTurns=true)",
    ));
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
    });

    expect(client.resumeThread).toHaveBeenCalledWith({ threadId: "thread-a", excludeTurns: true });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "loadThread" }));
  });

  it("returns to active history before creating a new Session", async () => {
    const { client, props } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    act(() => result.current.showArchivedHistory(true));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalledWith(
      expect.objectContaining({ archived: true }),
    ));
    act(() => result.current.startNewTask());
    await waitFor(() => expect(result.current.historyArchived).toBe(false));

    await act(async () => {
      expect(await result.current.send("new Session")).toBe(true);
    });
    expect(result.current.historyArchived).toBe(false);
  });

  it("does not restart a fast inline review after its completion event", async () => {
    const { client, props, running } = setup();
    const { result } = renderHook(() => useThreadController(props));
    const response = await client.startReview({ threadId: "thread-a" });
    client.startReview.mockImplementationOnce(async () => {
      result.current.onTurnCompleted({ threadId: "thread-a", turn: turn("review-turn", "completed") });
      return response;
    });
    await act(async () => {
      await result.current.openThread("thread-a");
      await result.current.startReview({ type: "uncommittedChanges" });
    });
    expect(running.has("thread-a")).toBe(false);
  });

  it("reviews the active thread without switching subscriptions", async () => {
    const { client, props, dispatch } = setup();
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());
    await act(async () => {
      await result.current.openThread("thread-a");
      await result.current.startReview({ type: "uncommittedChanges" });
    });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "turnStarted",
      turn: expect.objectContaining({ id: "review-turn" }),
    }));
    expect(props.markThreadRunning).toHaveBeenCalledWith("thread-a", "review-turn", "review");

    expect(client.startReview).toHaveBeenCalledWith({ threadId: "thread-a", target: { type: "uncommittedChanges" } });
    expect(client.unsubscribeThread).not.toHaveBeenCalled();
  });

  it("restores an active Session as unknown instead of promising steering", async () => {
    const { client, props } = setup();
    client.resumeThread.mockResolvedValueOnce({
      thread: thread("thread-a", { status: { type: "active", activeFlags: [] } }),
      activePermissionProfile: { id: ":read-only", extends: null }, sandbox: { type: "readOnly", networkAccess: false },
      approvalPolicy: "on-request", approvalsReviewer: "user",
      initialTurnsPage: { data: [turn("turn-running")], nextCursor: null },
    });
    const { result } = renderHook(() => useThreadController(props));
    await waitFor(() => expect(client.listThreads).toHaveBeenCalled());

    await act(async () => {
      await result.current.openThread("thread-a");
    });

    expect(props.markThreadRunning).toHaveBeenCalledWith(
      "thread-a",
      "turn-running",
      "unknown",
    );
  });
});

it("notifies side-chat ownership only on new creation, reset and successful deletion", async () => {
  const { props, client } = setup();
  const onThreadCreated = vi.fn();
  const onNewTask = vi.fn();
  const onThreadDeleted = vi.fn();
  const { result } = renderHook(() => useThreadController({ ...props, onThreadCreated, onNewTask, onThreadDeleted }));
  await act(async () => { await result.current.send("first"); });
  expect(onThreadCreated).toHaveBeenCalledExactlyOnceWith("thread-new");
  act(() => result.current.startNewTask());
  expect(onNewTask).toHaveBeenCalledTimes(1);
  await act(async () => { await result.current.openThread("thread-a"); });
  expect(onThreadCreated).toHaveBeenCalledTimes(1);
  client.deleteThread.mockRejectedValueOnce(new Error("denied"));
  await act(async () => { expect(await result.current.deleteThread("thread-b")).toBe(false); });
  expect(onThreadDeleted).not.toHaveBeenCalled();
  await act(async () => { expect(await result.current.deleteThread("thread-b")).toBe(true); });
  expect(onThreadDeleted).toHaveBeenCalledExactlyOnceWith("thread-b");
});
