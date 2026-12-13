import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { ModeKind } from "../../generated/app-server/ModeKind";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadNameUpdatedNotification } from "../../generated/app-server/v2/ThreadNameUpdatedNotification";
import type { ThreadStartedNotification } from "../../generated/app-server/v2/ThreadStartedNotification";
import type { ThreadStatusChangedNotification } from "../../generated/app-server/v2/ThreadStatusChangedNotification";
import type { TurnCompletedNotification } from "../../generated/app-server/v2/TurnCompletedNotification";
import type { TurnStartedNotification } from "../../generated/app-server/v2/TurnStartedNotification";
import type { ThreadSettingsUpdateParams } from "../../generated/app-server/v2/ThreadSettingsUpdateParams";
import type { TurnSettingsUpdateParams } from "../../generated/app-server/v2/TurnSettingsUpdateParams";
import { errorMessage } from "../../shared/errors";
import type { ApprovalReviewerMode, PermissionMode } from "../approvals/permissionModes";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";
import type { FileMention, ImageAttachment, SkillMention } from "./sessionInput";
import type { ThreadQueueChangedNotification } from "../../generated/app-server/v2/ThreadQueueChangedNotification";
import { useNativeQueue } from "./useNativeQueue";
import { useThreadRevert } from "./useThreadRevert";
import type { RunningTurn, RunningTurnKind } from "./useRunningTurns";
import { useThreadActions } from "./useThreadActions";
import { useThreadHistory } from "./useThreadHistory";
import { useThreadReview } from "./useThreadReview";
import { useTurnExecution } from "./useTurnExecution";

type EnsureConnected = () => Promise<AppServerClient>;

interface Props {
  codexHome?: string;
  onThreadCreated?: (threadId: string) => void;
  onThreadDeleted?: (threadId: string) => void;
  onNewTask?: () => void;
  clientRef: MutableRefObject<AppServerClient | null>;
  ensureConnected: EnsureConnected;
  settings: ModelSettings;
  personalization?: PersonalizationSettings;
  permissionMode: PermissionMode;
  approvalReviewer: ApprovalReviewerMode;
  projectCwd: string | null;
  settingsReady?: boolean;
  dispatch: Dispatch<AgentSessionAction>;
  submitting: boolean;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void;
  markThreadStopped: (threadId: string) => void;
  markThreadStatus: (threadId: string, status: Thread["status"]) => void;
  getRunningTurn: (threadId: string) => RunningTurn | undefined;
  isThreadRunning: (threadId: string) => boolean;
}

function activeTurn(thread: Thread) {
  return [...thread.turns].reverse().find((turn) => turn.status === "inProgress");
}

function canResumeAfterReadError(error: unknown) {
  const message = errorMessage(error);
  return message.includes("paginated threads do not support thread/read(includeTurns=true)")
    || message.includes("includeTurns is unavailable before first user message")
    || message.includes("ephemeral threads do not support includeTurns");
}

export function useThreadController(props: Props) {
  const {
    approvalReviewer,
    onThreadCreated, onThreadDeleted, onNewTask,
    clientRef,
    dispatch,
    ensureConnected,
    getRunningTurn,
    isThreadRunning,
    markThreadRunning,
    markThreadStatus,
    markThreadStopped,
    permissionMode,
    projectCwd,
    settingsReady = true,
    setError,
    setSubmitting,
    settings,
    personalization = { customInstructions: "", theme: "light" },
    submitting,
  } = props;
  const threadIdRef = useRef<string | null>(null);
  const completedTurnIdRef = useRef<string | null>(null);
  const threadOperationRef = useRef(false);
  const queueRemovalRef = useRef<symbol | null>(null);
  const subscribedThreadIdsRef = useRef(new Set<string>());
  const [openingThreadId, setOpeningThreadId] = useState<string | null>(null);
  const { queuedTurns: queuedTurnsByThread, get: getQueued, clearThread: clearQueuedThread, clear: clearQueued, add: addQueued, remove: removeNativeQueued, start: startQueued, refresh: refreshNativeQueue } = useNativeQueue({
    codexHome: props.codexHome, ensureConnected, setError, defaults: { settings, permissionMode, approvalReviewer },
  });

  const currentThreadId = useCallback(() => threadIdRef.current, []);
  const threadHistory = useThreadHistory({
    ensureConnected: ensureConnected,
    dispatch: dispatch,
    currentThreadId,
    enabled: settingsReady,
  });
  const {
    archived: historyArchived,
    error: historyError,
    hasMore: historyHasMore,
    loadMore: loadMoreHistory,
    loading: historyLoading,
    refresh: refreshHistory,
    remove: removeFromHistory,
    rename: renameInHistory,
    showActiveWith,
    showArchived: showArchivedHistory,
    threads: history,
    clearReceipts,
    updateStatus: updateHistoryStatus,
    upsert: upsertHistory,
  } = threadHistory;

  const applyThreadRuntimeState = useCallback((thread: Thread) => {
    const runningTurn = activeTurn(thread);
    if (runningTurn) markThreadRunning(thread.id, runningTurn.id, "unknown");
    else markThreadStatus(thread.id, thread.status);
  }, [markThreadRunning, markThreadStatus]);

  const unsubscribeIfIdle = useCallback(async (threadId: string | null) => {
    if (!threadId || isThreadRunning(threadId) || !subscribedThreadIdsRef.current.has(threadId)) {
      return;
    }
    subscribedThreadIdsRef.current.delete(threadId);
    try {
      const client = await ensureConnected();
      await client.unsubscribeThread({ threadId });
    } catch (unsubscribeError) {
      subscribedThreadIdsRef.current.add(threadId);
      setError(errorMessage(unsubscribeError));
    }
  }, [ensureConnected, isThreadRunning, setError]);

  const ensureActiveThread = useCallback(async () => {
    const threadId = threadIdRef.current;
    if (!threadId) throw new Error("请先发送一条消息创建 Session");
    const client = await ensureConnected();
    if (!subscribedThreadIdsRef.current.has(threadId)) {
      const response = await client.resumeThread({ threadId, excludeTurns: true });
      subscribedThreadIdsRef.current.add(threadId);
      // History is already paged into the reducer. A metadata-only resume must
      // not clear it by dispatching loadThread with an empty turns array.
      dispatch({ type: "updateThread", thread: response.thread });
      applyThreadRuntimeState(response.thread);
    }
    return { client, threadId };
  }, [applyThreadRuntimeState, dispatch, ensureConnected]);

  const { send, steer, interrupt } = useTurnExecution({
    completedTurnIdRef,
    onThreadCreated,
    clientRef: clientRef,
    threadIdRef,
    threadOperationRef,
    subscribedThreadIdsRef,
    ensureConnected: ensureConnected,
    ensureActiveThread,
    settings: settings,
    personalization,
    permissionMode: permissionMode,
    approvalReviewer: approvalReviewer,
    projectCwd: projectCwd,
    submitting: submitting,
    setSubmitting: setSubmitting,
    setError: setError,
    dispatch: dispatch,
    getRunningTurn: getRunningTurn,
    isThreadRunning: isThreadRunning,
    markThreadRunning: markThreadRunning,
    markThreadStopped: markThreadStopped,
    showActiveWith,
  });

  /**
   * Apply settings through app-server without recreating the thread. The
   * server remains authoritative and emits thread/settings/updated, which is
   * consumed by the session reducer. When a live turn supports publication,
   * also publish the same model controls to that turn.
   */
  const updateThreadSettings = useCallback(async (params: Omit<ThreadSettingsUpdateParams, "threadId">) => {
    const threadId = threadIdRef.current;
    if (!threadId) return false;
    const { client } = await ensureActiveThread();
    await client.updateThreadSettings({ threadId, ...params });
    const runningTurn = getRunningTurn(threadId);
    if (runningTurn?.turnId && (params.model !== undefined || params.effort !== undefined || params.summary !== undefined || params.serviceTier !== undefined)) {
      const turnParams: TurnSettingsUpdateParams = {
        threadId,
        turnId: runningTurn.turnId,
        model: params.model,
        effort: params.effort,
        summary: params.summary,
        serviceTier: params.serviceTier,
      };
      await client.updateTurnSettings(turnParams);
    }
    return true;
  }, [ensureActiveThread, getRunningTurn]);

  const queue = useCallback((
    text: string,
    mentions: FileMention[] = [],
    skills: SkillMention[] = [],
    collaborationMode: ModeKind = "default",
    images: ImageAttachment[] = [],
  ) => {
    const message = text.trim();
    const threadId = threadIdRef.current;
    if ((!message && mentions.length === 0 && images.length === 0)
      || !threadId || (!submitting && !isThreadRunning(threadId))) return false;
    return addQueued(threadId, {
      text: message, mentions: [...mentions], skills: [...skills], images: [...images],
      collaborationMode, settings: { ...settings }, permissionMode, approvalReviewer,
    });
  }, [addQueued, approvalReviewer, isThreadRunning, permissionMode, settings, submitting]);

  const { revertLastMessage, onThreadReverted, invalidate: invalidateRevert, reset: resetRevert } = useThreadRevert({
    threadIdRef, threadOperationRef, ensureActiveThread, ensureConnected, isThreadRunning,
    dispatch, setSubmitting, setError, refreshHistory,
  });

  const clearActiveThread = useCallback(() => {
    onNewTask?.();
    const previousThreadId = threadIdRef.current;
    invalidateRevert();
    threadIdRef.current = null;
    setSubmitting(false);
    setError("");
    dispatch({ type: "clear" });
    showArchivedHistory(false);
    void unsubscribeIfIdle(previousThreadId);
  }, [dispatch, invalidateRevert, onNewTask, setError, setSubmitting, showArchivedHistory, unsubscribeIfIdle]);

  const {
    threadActionId,
    isActionInProgress,
    invalidateActions,
    renameThread,
    toggleThreadPin,
    archiveThread,
    unarchiveThread,
    deleteThread,
    forkThread,
  } = useThreadActions({
    onThreadDeleted,
    threadIdRef,
    threadOperationRef,
    subscribedThreadIdsRef,
    ensureConnected,
    isThreadRunning,
    setError,
    dispatch,
    applyThreadRuntimeState,
    clearActiveThread,
    clearQueuedThread,
    removeFromHistory,
    renameInHistory,
    showActiveWith,
    unsubscribeIfIdle,
  });

  const openThread = useCallback(async (threadId: string) => {
    if (threadOperationRef.current || isActionInProgress()) return false;
    if (threadId === threadIdRef.current) return true;
    threadOperationRef.current = true;
    invalidateRevert();
    setOpeningThreadId(threadId);
    setError("");
    const previousThreadId = threadIdRef.current;
    try {
      await unsubscribeIfIdle(previousThreadId);
      const client = await ensureConnected();
      let openedThread: Thread;
      try {
        // Prefer the paginated history contract so opening a large session
        // does not block the renderer with one unbounded payload.
        openedThread = (await client.readThreadWithHistory(threadId)).thread;
      } catch (historyError) {
        if (!errorMessage(historyError).includes("list_turns is not supported yet") && !canResumeAfterReadError(historyError)) throw historyError;
        try {
          openedThread = (await client.readThread({ threadId, includeTurns: true })).thread;
        } catch (readError) {
          if (!canResumeAfterReadError(readError)) throw historyError;
          openedThread = (await client.resumeThread({ threadId, excludeTurns: true })).thread;
          subscribedThreadIdsRef.current.add(threadId);
        }
      }
      threadIdRef.current = openedThread.id;
      applyThreadRuntimeState(openedThread);
      setSubmitting(false);
      dispatch({ type: "loadThread", thread: openedThread });
      void refreshNativeQueue(openedThread.id).catch(() => undefined);
      return true;
    } catch (readError) {
      setError(errorMessage(readError));
      return false;
    } finally {
      threadOperationRef.current = false;
      setOpeningThreadId(null);
    }
  }, [
    applyThreadRuntimeState,
    dispatch,
    ensureConnected,
    setError,
    setSubmitting,
    isActionInProgress,
    invalidateRevert,
    refreshNativeQueue,
    unsubscribeIfIdle,
  ]);

  const startNewTask = useCallback(() => {
    if (threadOperationRef.current || isActionInProgress()) return;
    clearActiveThread();
  }, [clearActiveThread, isActionInProgress]);

  const startReview = useThreadReview({
    threadIdRef,
    completedTurnIdRef,
    threadOperationRef,
    ensureActiveThread,
    dispatch,
    markThreadRunning,
    setError,
  });

  const onTurnStarted = useCallback((notification: TurnStartedNotification) => {
    if (notification.threadId === threadIdRef.current) invalidateRevert();
    markThreadRunning(notification.threadId, notification.turn.id, "unknown");
    if (notification.threadId === threadIdRef.current) {
      setSubmitting(false);
      dispatch({
        type: "turnStarted",
        turn: notification.turn,
        startedAt: Date.now() / 1_000,
      });
    }
  }, [dispatch, invalidateRevert, markThreadRunning, setSubmitting]);

  const onTurnCompleted = useCallback((notification: TurnCompletedNotification) => {
    markThreadStopped(notification.threadId);
    if (notification.threadId === threadIdRef.current) {
      completedTurnIdRef.current = notification.turn.id;
      setSubmitting(false);
      dispatch({
        type: "turnCompleted",
        notification,
        completedAt: Date.now() / 1_000,
      });
      const completedError = notification.turn.error?.message;
      if (completedError) {
        setError((current) => current === completedError ? "" : current);
      }
    } else if (notification.turn.status !== "completed" || !getQueued(notification.threadId).some(item => !item.addFailure)) {
      void unsubscribeIfIdle(notification.threadId);
    }
    void refreshHistory();
  }, [dispatch, markThreadStopped, setError, setSubmitting, getQueued, refreshHistory, unsubscribeIfIdle]);

  const onThreadQueueChanged = useCallback((notification: ThreadQueueChangedNotification) => {
    void refreshNativeQueue(notification.threadId).catch((error) => setError(`队列状态同步失败：${errorMessage(error)}`));
  }, [refreshNativeQueue, setError]);

  const onThreadName = useCallback((notification: ThreadNameUpdatedNotification) => {
    renameInHistory(notification.threadId, notification.threadName ?? null);
    dispatch({
      type: "renameThread",
      threadId: notification.threadId,
      name: notification.threadName ?? null,
    });
  }, [dispatch, renameInHistory]);

  const onThreadStarted = useCallback((notification: ThreadStartedNotification) => {
    // Ephemeral side chats own their subscription until their panel closes.
    if (notification.thread.threadSource !== "codex-shell-side-chat") subscribedThreadIdsRef.current.add(notification.thread.id);
    applyThreadRuntimeState(notification.thread);
    if (!historyArchived && !notification.thread.ephemeral) {
      upsertHistory(notification.thread);
    }
  }, [applyThreadRuntimeState, historyArchived, upsertHistory]);

  const onThreadStatus = useCallback((notification: ThreadStatusChangedNotification) => {
    markThreadStatus(notification.threadId, notification.status);
    updateHistoryStatus(notification.threadId, notification.status);
    dispatch({
      type: "threadStatusChanged",
      threadId: notification.threadId,
      status: notification.status,
    });
  }, [dispatch, markThreadStatus, updateHistoryStatus]);

  const removeThread = useCallback((threadId: string) => {
    subscribedThreadIdsRef.current.delete(threadId);
    markThreadStopped(threadId);
    clearQueuedThread(threadId);
    removeFromHistory(threadId);
    if (threadId === threadIdRef.current) startNewTask();
  }, [markThreadStopped, clearQueuedThread, removeFromHistory, startNewTask]);

  const onThreadUnarchived = useCallback((threadId: string) => {
    if (historyArchived) removeFromHistory(threadId);
  }, [historyArchived, removeFromHistory]);

  const onThreadClosed = useCallback((threadId: string) => {
    subscribedThreadIdsRef.current.delete(threadId);
    markThreadStopped(threadId);
    clearQueuedThread(threadId, true);
    const status = { type: "notLoaded" } as const;
    updateHistoryStatus(threadId, status);
    dispatch({ type: "threadStatusChanged", threadId, status });
  }, [dispatch, markThreadStopped, clearQueuedThread, updateHistoryStatus]);

  const reset = useCallback(() => {
    completedTurnIdRef.current = null;
    clearReceipts();
    invalidateActions();
    threadIdRef.current = null;
    subscribedThreadIdsRef.current.clear();
    resetRevert();
    queueRemovalRef.current = null;
    threadOperationRef.current = false;
    clearQueued(true);
    setSubmitting(false);
    dispatch({ type: "clear" });
  }, [clearQueued, clearReceipts, dispatch, invalidateActions, resetRevert, setSubmitting]);

  const removeQueued = useCallback(async (queuedTurnId: string) => {
    const threadId = threadIdRef.current;
    if (!threadId || threadOperationRef.current) throw new Error("会话正在处理其他操作，请稍后重试。");
    const token = Symbol(queuedTurnId);
    queueRemovalRef.current = token;
    threadOperationRef.current = true;
    setSubmitting(true);
    try { await removeNativeQueued(threadId, queuedTurnId); }
    finally {
      if (queueRemovalRef.current === token) {
        queueRemovalRef.current = null;
        threadOperationRef.current = false;
        setSubmitting(false);
      }
    }
  }, [removeNativeQueued, setSubmitting]);

  const resumeQueued = useCallback(async () => {
    const threadId = threadIdRef.current;
    if (!threadId || submitting || isThreadRunning(threadId)) return false;
    return startQueued(threadId);
  }, [isThreadRunning, submitting, startQueued]);

  return {
    currentThreadId,
    revertLastMessage,
    onThreadReverted,
    ensureActiveThread,
    history,
    historyArchived,
    historyLoading,
    historyError,
    historyHasMore,
    historyReadStates: threadHistory.readStates,
    markThreadRead: threadHistory.markRead,
    onReadStateChanged: threadHistory.onReadStateChanged,
    onSectionChanged: threadHistory.onSectionChanged,
    openingThreadId,
    threadActionId,
    refreshHistory,
    showArchivedHistory,
    loadMoreHistory,
    send,
    queue,
    queuedTurns: threadIdRef.current ? queuedTurnsByThread.get(threadIdRef.current) ?? [] : [],
    removeQueued,
    resumeQueued,
    steer,
    interrupt,
    updateThreadSettings,
    openThread,
    startNewTask,
    renameThread,
    toggleThreadPin,
    archiveThread,
    unarchiveThread,
    deleteThread,
    forkThread,
    startReview,
    onTurnStarted,
    onTurnCompleted,
    onThreadName,
    onThreadStarted,
    onThreadStatus,
    removeThread,
    onThreadUnarchived,
    onThreadClosed,
    onThreadQueueChanged,
    reset,
  };
}
