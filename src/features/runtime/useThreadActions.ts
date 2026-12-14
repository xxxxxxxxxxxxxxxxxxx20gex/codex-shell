import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadSettingsUpdateParams } from "../../generated/app-server/v2/ThreadSettingsUpdateParams";
import { errorMessage } from "../../shared/errors";
import { threadPermissions } from "../approvals/permissionModes";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";
import { isThreadPinned, PINNED_THREAD_SECTION_ID } from "../threads/threadPresentation";

interface Props {
  onThreadDeleted?: (threadId: string) => void;
  threadIdRef: MutableRefObject<string | null>;
  threadOperationRef: MutableRefObject<boolean>;
  subscribedThreadIdsRef: MutableRefObject<Set<string>>;
  ensureConnected: () => Promise<AppServerClient>;
  ensureActiveThread: () => Promise<{ client: AppServerClient; threadId: string }>;
  isThreadRunning: (threadId: string) => boolean;
  setError: Dispatch<SetStateAction<string>>;
  dispatch: Dispatch<AgentSessionAction>;
  applyThreadRuntimeState: (thread: Thread) => void;
  clearActiveThread: () => void;
  clearQueuedThread: (threadId: string) => void;
  removeFromHistory: (threadId: string) => void;
  renameInHistory: (threadId: string, name: string | null) => void;
  showActiveWith: (thread: Thread) => void;
  unsubscribeIfIdle: (threadId: string | null) => Promise<void>;
}

export function useThreadActions({
  onThreadDeleted,
  threadIdRef,
  threadOperationRef,
  subscribedThreadIdsRef,
  ensureConnected,
  ensureActiveThread,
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
}: Props) {
  const actionRef = useRef<{ threadId: string; token: symbol } | null>(null);
  const [threadActionId, setThreadActionId] = useState<string | null>(null);

  const beginAction = useCallback((threadId: string) => {
    if (threadOperationRef.current || actionRef.current) return null;
    const token = Symbol(threadId);
    threadOperationRef.current = true;
    actionRef.current = { threadId, token };
    setThreadActionId(threadId);
    return token;
  }, [threadOperationRef]);

  const isCurrent = useCallback((token: symbol) => actionRef.current?.token === token, []);

  const finishAction = useCallback((token: symbol) => {
    if (actionRef.current?.token !== token) return;
    actionRef.current = null;
    threadOperationRef.current = false;
    setThreadActionId(null);
  }, [threadOperationRef]);

  const isActionInProgress = useCallback(() => actionRef.current !== null, []);

  const invalidateActions = useCallback(() => {
    if (actionRef.current) threadOperationRef.current = false;
    actionRef.current = null;
    setThreadActionId(null);
  }, [threadOperationRef]);

  const changePermissions = useCallback(async (params: Pick<ThreadSettingsUpdateParams, "permissions" | "approvalPolicy" | "approvalsReviewer">) => {
    const threadId = threadIdRef.current;
    if (!threadId) return;
    const token = beginAction(threadId);
    if (!token) return setError("会话正在处理其他操作，请稍后再修改权限。");
    try {
      const { client } = await ensureActiveThread();
      if (!isCurrent(token)) return;
      // The acknowledgement is empty. Only thread/settings/updated changes the displayed selection.
      await client.updateThreadSettings({ ...params, threadId });
    } catch (error) {
      if (isCurrent(token)) setError(`权限设置未能同步：${errorMessage(error)}`);
    } finally {
      finishAction(token);
    }
  }, [beginAction, ensureActiveThread, finishAction, isCurrent, setError, threadIdRef]);

  const renameThread = useCallback(async (threadId: string, name: string) => {
    const normalizedName = name.trim();
    if (!normalizedName) return false;
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      await client.setThreadName({ threadId, name: normalizedName });
      if (!isCurrent(token)) return false;
      renameInHistory(threadId, normalizedName);
      dispatch({ type: "renameThread", threadId, name: normalizedName });
      return true;
    } catch (renameError) {
      if (isCurrent(token)) setError(errorMessage(renameError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, dispatch, ensureConnected, finishAction, isCurrent, renameInHistory, setError]);

  const toggleThreadPin = useCallback(async (thread: Thread) => {
    const token = beginAction(thread.id);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      const pinned = !isThreadPinned(thread);
      await client.moveThreadToSection({
        threadId: thread.id,
        sectionId: pinned ? PINNED_THREAD_SECTION_ID : null,
      });
      // The section change notification supplies the authoritative update path.
      return isCurrent(token);
    } catch (pinError) {
      if (isCurrent(token)) setError(errorMessage(pinError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, ensureConnected, finishAction, isCurrent, setError]);

  const removeThreadFromServer = useCallback(async (
    threadId: string,
    remove: (client: AppServerClient, threadId: string) => Promise<unknown>,
  ) => {
    if (isThreadRunning(threadId)) return false;
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      await remove(client, threadId);
      if (!isCurrent(token)) return false;
      clearQueuedThread(threadId);
      if (threadId === threadIdRef.current) clearActiveThread();
      removeFromHistory(threadId);
      return true;
    } catch (removeError) {
      if (isCurrent(token)) setError(errorMessage(removeError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, clearActiveThread, clearQueuedThread, ensureConnected, finishAction, isCurrent, isThreadRunning, removeFromHistory, setError, threadIdRef]);

  const archiveThread = useCallback(
    (threadId: string) => removeThreadFromServer(threadId, (client, id) => client.archiveThread({ threadId: id })),
    [removeThreadFromServer],
  );

  const unarchiveThread = useCallback(async (threadId: string) => {
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      await client.unarchiveThread({ threadId });
      if (!isCurrent(token)) return false;
      removeFromHistory(threadId);
      return true;
    } catch (unarchiveError) {
      if (isCurrent(token)) setError(errorMessage(unarchiveError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, ensureConnected, finishAction, isCurrent, removeFromHistory, setError]);

  const deleteThread = useCallback(
    (threadId: string) => removeThreadFromServer(threadId, async (client, id) => {
      await client.deleteThread({ threadId: id });
      onThreadDeleted?.(id);
    }),
    [onThreadDeleted, removeThreadFromServer],
  );

  const forkThread = useCallback(async (threadId: string, lastTurnId?: string) => {
    if (!lastTurnId && isThreadRunning(threadId)) return false;
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      const response = await client.forkThread({ threadId, lastTurnId, ephemeral: false, excludeTurns: true });
      if (!isCurrent(token)) return false;
      const { thread } = await client.hydrateThreadHistory(response.thread, undefined);
      if (!isCurrent(token)) return false;
      await unsubscribeIfIdle(threadIdRef.current);
      if (!isCurrent(token)) return false;
      threadIdRef.current = thread.id;
      subscribedThreadIdsRef.current.add(thread.id);
      applyThreadRuntimeState(thread);
      dispatch({ type: "loadThread", thread, permissions: threadPermissions(response) });
      showActiveWith(thread);
      return true;
    } catch (forkError) {
      if (isCurrent(token)) setError(errorMessage(forkError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [applyThreadRuntimeState, beginAction, dispatch, ensureConnected, finishAction, isCurrent, isThreadRunning, setError, showActiveWith, subscribedThreadIdsRef, threadIdRef, unsubscribeIfIdle]);

  return {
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
  };
}
