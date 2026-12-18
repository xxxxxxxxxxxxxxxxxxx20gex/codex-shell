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
import { threadPermissions, type ApprovalReviewerMode, type PermissionMode } from "../approvals/permissionModes";
import { resumeWithHistory } from "./threadHistoryClient";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";
import type { FileMention, ImageAttachment, SkillMention } from "./sessionInput";
import type { ThreadQueueChangedNotification } from "../../generated/app-server/v2/ThreadQueueChangedNotification";
import { useNativeQueue } from "./useNativeQueue";
import { useThreadRevert } from "./useThreadRevert";
import { SIDE_CHAT_SOURCE } from "./useSideChat";
import { PLUGIN_SOURCE } from "./pluginAgent";
import type { RunningTurn, RunningTurnKind } from "./useRunningTurns";
import { useThreadActions } from "./useThreadActions";
import { useThreadHistory } from "./useThreadHistory";
import { useThreadReview } from "./useThreadReview";
import { useTurnExecution } from "./useTurnExecution";

type EnsureConnected = () => Promise<AppServerClient>;

interface Props {
  titles?: import("./firstTurnTitles").FirstTurnTitles;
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
    personalization,
    submitting,
  } = props;
  const threadIdRef = useRef<string | null>(null);
  const completedTurnIdRef = useRef<string | null>(null);
  const threadOperationRef = useRef(false);
  const queueRemovalRef = useRef<symbol | null>(null);
  const subscribedThreadIdsRef = useRef(new Set<string>());
  const [openingThreadId, setOpeningThreadId] = useState<string | null>(null);
  const { queuedTurns: queuedTurnsByThread, get: getQueued, clearThread: clearQueuedThread, clear: clearQueued, add: addQueued, remove: removeNativeQueued, start: startQueued, refresh: refreshNativeQueue } = useNativeQueue({
    codexHome: props.codexHome, ensureConnected, setError,
  });

  const currentThreadId = useCallback(() => threadIdRef.current, []);
  const threadHistory = useThreadHistory({
    codexHome: props.codexHome,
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
    const subscriptions = subscribedThreadIdsRef.current;
    if (!threadId || isThreadRunning(threadId) || !subscriptions.delete(threadId)) return;
    try {
      const client = await ensureConnected();
      if (subscriptions !== subscribedThreadIdsRef.current) return;
      await client.unsubscribeThread({ threadId });
    } catch (unsubscribeError) {
      if (subscriptions !== subscribedThreadIdsRef.current) return;
      subscriptions.add(threadId);
      setError(errorMessage(unsubscribeError));
    }
  }, [ensureConnected, isThreadRunning, setError]);

  const ensureActiveThread = useCallback(async () => {
    const threadId = threadIdRef.current;
    if (!threadId) throw new Error("请先发送一条消息创建 Session");
    const subscriptions = subscribedThreadIdsRef.current;
    const client = await ensureConnected();
    if (subscriptions !== subscribedThreadIdsRef.current || threadId !== threadIdRef.current) throw new Error("当前会话已切换");
    if (!subscriptions.has(threadId)) {
      const response = await client.resumeThread({ threadId, excludeTurns: true });
      if (subscriptions !== subscribedThreadIdsRef.current || threadId !== threadIdRef.current) throw new Error("当前会话已切换");
      subscriptions.add(threadId);
      // History is already paged into the reducer. A metadata-only resume must
      // not clear it by dispatching loadThread with an empty turns array.
      dispatch({ type: "updateThread", thread: response.thread, permissions: threadPermissions(response) });
      applyThreadRuntimeState(response.thread);
    }
    return { client, threadId };
  }, [applyThreadRuntimeState, dispatch, ensureConnected]);

  const { send, steer, interrupt } = useTurnExecution({
    titles: props.titles,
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
    showActiveWith,
  });

  /**
   * Apply settings through app-server without recreating the thread. The
   * server remains authoritative and emits thread/settings/updated, which is
   * consumed by the session reducer. When a live turn supports publication,
   * also publish the same model controls to that turn.
   */
  const updateThreadSettings = useCallback(async (params: Pick<ThreadSettingsUpdateParams, "model" | "effort" | "summary" | "serviceTier">) => {
    const threadId = threadIdRef.current;
    if (!threadId) return false;
    const { client } = await ensureActiveThread();
    await client.updateThreadSettings({ threadId, ...params });
    const runningTurn = getRunningTurn(threadId);
    if (runningTurn?.turnId) {
      const turnParams: TurnSettingsUpdateParams = { threadId, turnId: runningTurn.turnId, ...params };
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
      || !threadId || (threadOperationRef.current && !submitting) || (!submitting && !isThreadRunning(threadId))) return false;
    return addQueued(threadId, {
      text: message, mentions: [...mentions], skills: [...skills], images: [...images],
      collaborationMode,
    });
  }, [addQueued, isThreadRunning, submitting]);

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
    changePermissions,
    isActionInProgress,
    invalidateActions,
    renameThread,
    toggleThreadPin,
    archiveThread,
    unarchiveThread,
    deleteThread,
    forkThread,
  } = useThreadActions({
    ensureActiveThread,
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
    const subscriptions = subscribedThreadIdsRef.current;
    const isCurrent = () => subscriptions === subscribedThreadIdsRef.current;
    try {
      const client = await ensureConnected();
      if (!isCurrent()) return false;
      const { thread: openedThread, permissions } = await resumeWithHistory(client, threadId);
      if (!isCurrent()) return false;
      subscriptions.add(openedThread.id);
      threadIdRef.current = openedThread.id;
      applyThreadRuntimeState(openedThread);
      setSubmitting(false);
      dispatch({ type: "loadThread", thread: openedThread, permissions });
      void refreshNativeQueue(openedThread.id).catch(error => {
        if (isCurrent() && threadIdRef.current === openedThread.id) setError(`队列状态同步失败：${errorMessage(error)}`);
      });
      await unsubscribeIfIdle(previousThreadId);
      return isCurrent();
    } catch (readError) {
      if (isCurrent()) {
        setError(errorMessage(readError));
        await unsubscribeIfIdle(threadId);
      }
      return false;
    } finally {
      if (isCurrent()) {
        threadOperationRef.current = false;
        setOpeningThreadId(null);
      }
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
    // Side chats and plugin turns release their own subscriptions.
    const source = notification.thread.threadSource;
    if (source !== SIDE_CHAT_SOURCE && source !== PLUGIN_SOURCE) subscribedThreadIdsRef.current.add(notification.thread.id);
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
    // The set's identity scopes outstanding starts/resumes to this runtime.
    subscribedThreadIdsRef.current = new Set();
    setOpeningThreadId(null);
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
    if (!threadId || threadOperationRef.current || submitting || isThreadRunning(threadId)) return false;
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
    resetHistory: threadHistory.resetHistory,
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
    hasQueuedTurns: queuedTurnsByThread.size > 0,
    queuedTurns: threadIdRef.current ? queuedTurnsByThread.get(threadIdRef.current) ?? [] : [],
    removeQueued,
    resumeQueued,
    steer,
    interrupt,
    changePermissions,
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
