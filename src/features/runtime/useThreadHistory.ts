import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadReadState } from "../../generated/app-server/v2/ThreadReadState";
import type { ThreadReadStateChangedNotification } from "../../generated/app-server/v2/ThreadReadStateChangedNotification";
import type { ThreadSectionChangedNotification } from "../../generated/app-server/v2/ThreadSectionChangedNotification";
import type { ThreadStatus } from "../../generated/app-server/v2/ThreadStatus";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";

interface PendingPage {
  fields: Map<string, Partial<Pick<Thread, "section" | "sectionEnteredAt" | "name" | "status">>>;
  receipts: Map<string, ThreadReadState>;
  removed: Set<string>;
}

interface Props {
  ensureConnected: () => Promise<AppServerClient>;
  dispatch: Dispatch<AgentSessionAction>;
  currentThreadId: () => string | null;
  enabled?: boolean;
}

function mergeThread(threads: Thread[], thread: Thread) {
  return [thread, ...threads.filter((item) => item.id !== thread.id)];
}

function retainBranchAncestors(listedThreads: Thread[], currentThreads: Thread[]) {
  const currentById = new Map(currentThreads.map((thread) => [thread.id, thread]));
  const retained = new Map(listedThreads.map((thread) => [thread.id, thread]));
  for (const thread of listedThreads) {
    let parentId = thread.forkedFromId;
    const visited = new Set<string>();
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = currentById.get(parentId);
      if (!parent) break;
      retained.set(parent.id, parent);
      parentId = parent.forkedFromId;
    }
  }
  return [...retained.values()];
}

export function useThreadHistory({ ensureConnected, dispatch, currentThreadId, enabled = true }: Props) {
  const initialLoadStartedRef = useRef(false);
  const pendingPage = useRef<PendingPage | null>(null);
  const [readStates, setReadStates] = useState<ReadonlyMap<string, ThreadReadState>>(new Map());
  const pendingWrites = useRef(new Map<string, symbol>());
  const sectionRequests = useRef(new Map<string, symbol>());
  const nextCursorRef = useRef<string | null>(null);
  const archivedRef = useRef(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [archived, setArchived] = useState(false);

  const load = useCallback(async (append: boolean, archivedView: boolean) => {
    const page: PendingPage = { fields: new Map(), receipts: new Map(), removed: new Set() };
    pendingPage.current = page;
    setLoading(true);
    setError("");
    try {
      const client = await ensureConnected();
      if (pendingPage.current !== page) return;
      const response = await client.listThreads({
        cursor: append ? nextCursorRef.current : null,
        limit: 30,
        sortKey: "recency_at",
        sortDirection: "desc",
        archived: archivedView,
      });
      if (pendingPage.current !== page) return;
      const listedThreads = response.data.filter(thread => !thread.ephemeral && !page.removed.has(thread.id))
        .map(thread => page.fields.has(thread.id) ? { ...thread, ...page.fields.get(thread.id) } : thread);
      const active = listedThreads.find((thread) => thread.id === currentThreadId());
      setReadStates(current => {
        const next = append ? new Map(current) : new Map<string, ThreadReadState>();
        for (const thread of listedThreads) {
          const receipt = page.receipts.get(thread.id) ?? response.readStates?.[thread.id];
          if (receipt) next.set(thread.id, receipt);
          else next.delete(thread.id);
        }
        return next;
      });
      if (active) dispatch({ type: "updateThread", thread: active });
      setThreads((current) => {
        if (append) {
          const byId = new Map(current.map((thread) => [thread.id, thread]));
          listedThreads.forEach((thread) => byId.set(thread.id, thread));
          return [...byId.values()];
        }
        if (archivedView) return listedThreads;
        const withAncestors = retainBranchAncestors(listedThreads, current);
        const currentActive = current.find((thread) => thread.id === currentThreadId());
        return currentActive && !active
          ? [currentActive, ...withAncestors.filter((thread) => thread.id !== currentActive.id)]
          : withAncestors;
      });
      nextCursorRef.current = response.nextCursor;
      setHasMore(response.nextCursor !== null);
      return true;
    } catch (loadError) {
      if (pendingPage.current === page) setError(errorMessage(loadError));
      return false;
    } finally {
      if (pendingPage.current === page) {
        pendingPage.current = null;
        setLoading(false);
      }
    }
  }, [currentThreadId, dispatch, ensureConnected]);

  const refresh = useCallback((append = false) => (
    load(append, archivedRef.current)
  ), [load]);

  const loadMore = useCallback(() => refresh(true), [refresh]);

  const onReadStateChanged = useCallback(({ threadId, readState }: ThreadReadStateChangedNotification) => {
    pendingPage.current?.receipts.set(threadId, readState);
    setReadStates(current => current.has(threadId) ? new Map(current).set(threadId, readState) : current);
  }, []);

  const markRead = useCallback(async (threadId: string, receipt: ThreadReadState, read: boolean) => {
    if (pendingWrites.current.has(threadId) || read === (receipt.firstUnread === null)) return;
    const token = Symbol();
    pendingWrites.current.set(threadId, token);
    setError(current => current.startsWith("更新会话已读状态失败：") ? "" : current);
    try {
      const client = await ensureConnected();
      if (pendingWrites.current.get(threadId) !== token) return;
      const { readState } = await client.updateReadState({
        threadId, operation: { type: read ? "read" : "unread" }, expectedRevision: receipt.revision,
      });
      if (pendingWrites.current.get(threadId) !== token) return;
      // A later notification can precede this response. Revisions are opaque.
      const receipts = pendingPage.current?.receipts;
      if (receipts && !receipts.has(threadId)) receipts.set(threadId, readState);
      setReadStates(current => current.get(threadId)?.revision === receipt.revision ? new Map(current).set(threadId, readState) : current);
    } catch (cause) {
      if (pendingWrites.current.get(threadId) !== token) return;
      const updated = await refresh();
      if (updated && pendingWrites.current.get(threadId) === token) setError(`更新会话已读状态失败：${errorMessage(cause)}`);
    } finally {
      if (pendingWrites.current.get(threadId) === token) pendingWrites.current.delete(threadId);
    }
  }, [ensureConnected, refresh]);

  const clearReceipts = useCallback(() => {
    pendingPage.current = null;
    setLoading(false);
    pendingWrites.current.clear();
    sectionRequests.current.clear();
    setReadStates(new Map());
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (initialLoadStartedRef.current) return;
    initialLoadStartedRef.current = true;
    void refresh();
  }, [enabled, refresh]);

  const showArchived = useCallback((nextArchived: boolean) => {
    if (nextArchived === archivedRef.current) return;
    archivedRef.current = nextArchived;
    nextCursorRef.current = null;
    setArchived(nextArchived);
    setHasMore(false);
    setThreads([]);
    clearReceipts();
    void load(false, nextArchived);
  }, [clearReceipts, load]);

  const upsert = useCallback((thread: Thread) => {
    setThreads((current) => mergeThread(current, thread));
  }, []);

  const onSectionChanged = useCallback(async ({ threadId }: ThreadSectionChangedNotification) => {
    const token = Symbol();
    sectionRequests.current.set(threadId, token);
    try {
      const client = await ensureConnected();
      if (sectionRequests.current.get(threadId) !== token) return;
      const { data } = await client.listThreads({ includedThreadIds: [threadId], archived: archivedRef.current, limit: 1 });
      if (sectionRequests.current.get(threadId) !== token || data[0]?.id !== threadId) return;
      const { section, sectionEnteredAt } = data[0];
      const fields = pendingPage.current?.fields;
      fields?.set(threadId, { ...fields.get(threadId), section, sectionEnteredAt });
      setThreads(current => current.map(t => t.id === threadId ? { ...t, section, sectionEnteredAt } : t));
      dispatch({ type: "threadSectionChanged", threadId, section, sectionEnteredAt });
    } catch (cause) {
      if (sectionRequests.current.get(threadId) === token) setError(`同步会话分组失败：${errorMessage(cause)}`);
    } finally {
      if (sectionRequests.current.get(threadId) === token) sectionRequests.current.delete(threadId);
    }
  }, [dispatch, ensureConnected]);

  const rename = useCallback((threadId: string, name: string | null) => {
    const fields = pendingPage.current?.fields;
    fields?.set(threadId, { ...fields.get(threadId), name });
    setThreads((current) => current.map((thread) => thread.id === threadId
      ? { ...thread, name }
      : thread));
  }, []);

  const updateStatus = useCallback((threadId: string, status: ThreadStatus) => {
    const fields = pendingPage.current?.fields;
    fields?.set(threadId, { ...fields.get(threadId), status });
    setThreads((current) => current.map((thread) => thread.id === threadId
      ? { ...thread, status }
      : thread));
  }, []);

  const remove = useCallback((threadId: string) => {
    pendingPage.current?.removed.add(threadId);
    sectionRequests.current.delete(threadId);
    pendingWrites.current.delete(threadId);
    setReadStates(current => {
      const next = new Map(current);
      next.delete(threadId);
      return next;
    });
    setThreads((current) => current.filter((thread) => thread.id !== threadId));
  }, []);

  const showActiveWith = useCallback((thread: Thread) => {
    const wasArchived = archivedRef.current;
    if (wasArchived) clearReceipts();
    pendingPage.current = null;
    archivedRef.current = false;
    nextCursorRef.current = null;
    setArchived(false);
    setLoading(false);
    setHasMore(false);
    setThreads((current) => wasArchived ? [thread] : mergeThread(current, thread));
  }, [clearReceipts]);

  return {
    threads,
    readStates,
    markRead,
    onReadStateChanged,
    clearReceipts,
    archived,
    loading,
    error,
    hasMore,
    refresh,
    loadMore,
    showArchived,
    upsert,
    onSectionChanged,
    rename,
    updateStatus,
    remove,
    showActiveWith,
  };
}
