import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadReadState } from "../../generated/app-server/v2/ThreadReadState";
import type { ThreadReadStateChangedNotification } from "../../generated/app-server/v2/ThreadReadStateChangedNotification";
import type { ThreadSectionChangedNotification } from "../../generated/app-server/v2/ThreadSectionChangedNotification";
import type { ThreadStatus } from "../../generated/app-server/v2/ThreadStatus";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";

type ThreadPatch = Partial<Pick<Thread, "section" | "sectionEnteredAt" | "name" | "status">>;

interface PendingPage {
  fields: Map<string, ThreadPatch>;
  receipts: Map<string, ThreadReadState>;
  removed: Set<string>;
}

interface Props {
  codexHome?: string;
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
    while (parentId && !retained.has(parentId)) {
      const parent = currentById.get(parentId);
      if (!parent) break;
      retained.set(parent.id, parent);
      parentId = parent.forkedFromId;
    }
  }
  return [...retained.values()];
}

export function useThreadHistory({ codexHome, ensureConnected, dispatch, currentThreadId, enabled = true }: Props) {
  const initialLoadStartedRef = useRef(false);
  const pendingPage = useRef<PendingPage | null>(null);
  const [{ threads, readStates }, setHistory] = useState<{ threads: Thread[]; readStates: ReadonlyMap<string, ThreadReadState> }>(
    () => ({ threads: [], readStates: new Map() }),
  );
  const pendingWrites = useRef(new Map<string, symbol>());
  const sectionRequests = useRef(new Map<string, symbol>());
  const nextCursorRef = useRef<string | null>(null);
  const archivedRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [archived, setArchived] = useState(false);

  const load = useCallback(async (append: boolean, archivedView: boolean) => {
    initialLoadStartedRef.current = true;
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
      const activeId = currentThreadId();
      const listed = new Map(listedThreads.map(thread => [thread.id, thread]));
      const active = activeId ? listed.get(activeId) : undefined;
      if (active) dispatch({ type: "updateThread", thread: active });
      setHistory(current => {
        let rows = listedThreads;
        if (append) {
          const byId = new Map(current.threads.map(thread => [thread.id, thread]));
          listed.forEach((thread, id) => byId.set(id, thread));
          rows = [...byId.values()];
        } else if (!archivedView) {
          const retainedActive = !active && current.threads.find(thread => thread.id === activeId);
          rows = retainBranchAncestors(retainedActive ? [retainedActive, ...rows] : rows, current.threads);
        }
        const receipts = new Map<string, ThreadReadState>();
        for (const { id } of rows) {
          const receipt = page.receipts.get(id) ?? (listed.has(id) ? response.readStates?.[id] : current.readStates.get(id));
          if (receipt) receipts.set(id, receipt);
        }
        return { threads: rows, readStates: receipts };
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
    setHistory(current => current.threads.some(thread => thread.id === threadId)
      ? { ...current, readStates: new Map(current.readStates).set(threadId, readState) } : current);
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
      setHistory(current => current.readStates.get(threadId)?.revision === receipt.revision
        ? { ...current, readStates: new Map(current.readStates).set(threadId, readState) } : current);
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
    setHistory(current => ({ ...current, readStates: new Map() }));
  }, []);

  const resetHistory = useCallback((nextArchived = false) => {
    clearReceipts();
    initialLoadStartedRef.current = false;
    archivedRef.current = nextArchived;
    nextCursorRef.current = null;
    setError("");
    setArchived(nextArchived);
    setHasMore(false);
    setHistory({ threads: [], readStates: new Map() });
  }, [clearReceipts]);

  useEffect(() => {
    // A directory switched offline needs its first page on the next connection.
    if (enabled && !initialLoadStartedRef.current) void refresh();
  }, [codexHome, enabled, refresh]);

  const showArchived = useCallback((nextArchived: boolean) => {
    if (nextArchived === archivedRef.current) return;
    resetHistory(nextArchived);
    void load(false, nextArchived);
  }, [resetHistory, load]);

  const upsert = useCallback((thread: Thread) => {
    setHistory(current => ({ ...current, threads: mergeThread(current.threads, thread) }));
  }, []);

  const patchThread = useCallback((threadId: string, patch: ThreadPatch) => {
    const fields = pendingPage.current?.fields;
    fields?.set(threadId, { ...fields.get(threadId), ...patch });
    setHistory(current => ({ ...current, threads: current.threads.map(t => t.id === threadId ? { ...t, ...patch } : t) }));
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
      patchThread(threadId, { section, sectionEnteredAt });
      dispatch({ type: "threadSectionChanged", threadId, section, sectionEnteredAt });
    } catch (cause) {
      if (sectionRequests.current.get(threadId) === token) setError(`同步会话分组失败：${errorMessage(cause)}`);
    } finally {
      if (sectionRequests.current.get(threadId) === token) sectionRequests.current.delete(threadId);
    }
  }, [dispatch, ensureConnected, patchThread]);

  const rename = useCallback((threadId: string, name: string | null) => {
    patchThread(threadId, { name });
  }, [patchThread]);

  const updateStatus = useCallback((threadId: string, status: ThreadStatus) => {
    patchThread(threadId, { status });
  }, [patchThread]);

  const remove = useCallback((threadId: string) => {
    pendingPage.current?.removed.add(threadId);
    sectionRequests.current.delete(threadId);
    pendingWrites.current.delete(threadId);
    setHistory(current => {
      const next = new Map(current.readStates);
      next.delete(threadId);
      return { threads: current.threads.filter(thread => thread.id !== threadId), readStates: next };
    });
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
    setHistory(current => ({ ...current, threads: wasArchived ? [thread] : mergeThread(current.threads, thread) }));
  }, [clearReceipts]);

  return {
    threads,
    readStates,
    markRead,
    onReadStateChanged,
    clearReceipts,
    resetHistory,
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
