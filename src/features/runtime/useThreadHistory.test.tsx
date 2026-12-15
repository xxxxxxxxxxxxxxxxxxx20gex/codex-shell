// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useThreadHistory } from "./useThreadHistory";
import type { AppServerClient } from "./appServerClient";
import type { Thread } from "../../generated/app-server/v2/Thread";

afterEach(cleanup);

function setup() {
  const receipt = { revision: "a", firstUnread: { type: "turn" as const, turnId: "1" } };
  const page = { data: [{ id: "t", name: "old", section: null }], readStates: { t: receipt }, nextCursor: null };
  const listThreads = vi.fn().mockResolvedValue(page);
  const updateReadState = vi.fn();
  const dispatch = vi.fn();
  const client = { listThreads, updateReadState } as unknown as AppServerClient;
  const { result } = renderHook(() => useThreadHistory({ ensureConnected: async () => client, currentThreadId: () => "t", dispatch, enabled: false }));
  return { result, page, receipt, listThreads, updateReadState, dispatch };
}

it("drops rows and cursors on an offline switch, then loads the new home once", async () => {
  const listThreads = vi.fn().mockResolvedValueOnce({ data: [{ id: "old" }], nextCursor: "old-page" })
    .mockResolvedValue({ data: [{ id: "new" }], nextCursor: null });
  const ensureConnected = async () => ({ listThreads }) as unknown as AppServerClient;
  const props = { ensureConnected, currentThreadId: () => null, dispatch: vi.fn() };
  const { result, rerender } = renderHook((codexHome: string) => useThreadHistory({ ...props, codexHome }), { initialProps: "old-home" });
  await act(async () => {});
  expect(result.current.hasMore).toBe(true);
  rerender("");
  act(() => result.current.resetHistory());
  expect(result.current.threads).toEqual([]);
  expect(result.current.hasMore).toBe(false);
  expect(listThreads).toHaveBeenCalledOnce();
  await act(async () => { rerender("new-home"); });
  expect(listThreads).toHaveBeenCalledTimes(2);
  expect(listThreads).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: null, archived: false }));
  expect(result.current.threads).toEqual([{ id: "new" }]);
});

it("keeps newer read notifications across delayed page and write responses", async () => {
  const { result, page, listThreads, receipt, updateReadState } = setup();
  await act(async () => { await result.current.refresh(); });
  let finishPage!: (value: unknown) => void;
  let finishWrite!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
  updateReadState.mockImplementationOnce(() => new Promise(resolve => { finishWrite = resolve; }));
  const newer = { revision: "c", firstUnread: { type: "threadStart" as const } };
  await act(async () => {
    const loading = result.current.refresh();
    const writing = result.current.markRead("t", receipt, true);
    await result.current.markRead("t", receipt, true);
    result.current.onReadStateChanged({ threadId: "t", readState: newer });
    finishWrite({ readState: { firstUnread: null, revision: "b" } });
    await writing;
    finishPage(page);
    await loading;
  });
  expect(updateReadState).toHaveBeenCalledExactlyOnceWith({ threadId: "t", operation: { type: "read" }, expectedRevision: "a" });
  expect(result.current.readStates.get("t")).toEqual(newer);
});

it("keeps receipts for the off-page active thread and ancestors but prunes discarded rows", async () => {
  const { result, receipt, listThreads } = setup();
  listThreads.mockResolvedValueOnce({ data: [{ id: "parent", name: "old" }], nextCursor: "next" })
    .mockResolvedValueOnce({ data: [{ id: "t" }, { id: "ancestor" }, { id: "discard" }],
      readStates: { t: receipt, ancestor: receipt, discard: receipt }, nextCursor: null })
    .mockResolvedValueOnce({ data: [{ id: "child", forkedFromId: "parent" }, { id: "parent", name: "new", forkedFromId: "ancestor" }], nextCursor: null });
  await act(async () => { await result.current.refresh(); await result.current.loadMore(); });
  const newer = { revision: "newer", firstUnread: null };
  await act(async () => {
    const refresh = result.current.refresh();
    result.current.onReadStateChanged({ threadId: "ancestor", readState: newer });
    await refresh;
  });
  expect(result.current.threads).toMatchObject([{ id: "t" }, { id: "child" }, { id: "parent", name: "new" }, { id: "ancestor" }]);
  expect(result.current.readStates).toEqual(new Map<string, typeof receipt | typeof newer>([["t", receipt], ["ancestor", newer]]));
  act(() => {
    for (const threadId of ["t", "child", "discard"]) result.current.onReadStateChanged({ threadId, readState: newer });
  });
  expect(result.current.readStates.get("t")).toEqual(newer);
  expect(result.current.readStates.get("child")).toEqual(newer);
  expect(result.current.readStates.has("discard")).toBe(false);
});

it("drops a stale receipt when Core no longer lists one for the row", async () => {
  const { result, listThreads, page } = setup();
  await act(async () => { await result.current.refresh(); });
  listThreads.mockResolvedValueOnce({ ...page, readStates: {} });
  await act(async () => { await result.current.refresh(); });
  expect(result.current.readStates.size).toBe(0);
});

it("refreshes after a revision conflict without repeating the write", async () => {
  const { result, receipt, updateReadState, listThreads } = setup();
  updateReadState.mockRejectedValueOnce(new Error("conflict"));
  await act(async () => { await result.current.markRead("t", receipt, true); });
  expect(updateReadState).toHaveBeenCalledTimes(1);
  expect(listThreads).toHaveBeenCalledTimes(1);
  expect(result.current.error).toContain("conflict");
});

it("merges only authoritative section fields and excludes deleted rows while listing", async () => {
  const { result, page, listThreads } = setup();
  const section = { id: "pinned" };
  let finish!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ data: [{ ...page.data[0], section, sectionEnteredAt: 42 }] });
  await act(async () => {
    const loading = result.current.refresh();
    result.current.rename("t", "renamed");
    result.current.remove("removed");
    await result.current.onSectionChanged({ threadId: "t", sectionId: section.id });
    finish({ ...page, data: [...page.data, { id: "removed" }] });
    await loading;
  });
  expect(listThreads).toHaveBeenLastCalledWith({ includedThreadIds: ["t"], archived: false, limit: 1 });
  expect(result.current.threads).toMatchObject([{ name: "renamed", section, sectionEnteredAt: 42 }]);
});

it("discards a pending page after resetting the runtime", async () => {
  const { result, listThreads } = setup();
  await act(async () => {
    const loading = result.current.refresh();
    result.current.clearReceipts();
    await loading;
  });
  expect(listThreads).not.toHaveBeenCalled();
  expect(result.current.readStates.size).toBe(0);
  expect(result.current.loading).toBe(false);
});

it("preserves names observed during an older list request without hiding future server changes", async () => {
  const old = { id: "t", name: "old", preview: "preview", ephemeral: false } as Thread;
  type Page = { data: Thread[]; nextCursor: string | null };
  let finish!: (page: Page) => void;
  const listThreads = vi.fn(() => new Promise<Page>((resolve) => { finish = resolve; }));
  const dispatch = vi.fn();
  const ensureConnected = async () => ({ listThreads }) as unknown as AppServerClient;
  const currentThreadId = () => "t";
  const { result } = renderHook(() => useThreadHistory({ ensureConnected, dispatch, currentThreadId, enabled: false }));
  act(() => result.current.upsert(old));
  let pending!: Promise<boolean | undefined>;
  await act(async () => { pending = result.current.refresh(); await Promise.resolve(); });
  act(() => result.current.rename("t", "manual name"));
  await act(async () => { finish({ data: [old], nextCursor: null }); await pending; });
  expect(result.current.threads[0].name).toBe("manual name");
  expect(dispatch).toHaveBeenLastCalledWith({ type: "updateThread", thread: { ...old, name: "manual name" } });
  await act(async () => { pending = result.current.refresh(); await Promise.resolve(); });
  await act(async () => { finish({ data: [{ ...old, name: "later server name" }], nextCursor: null }); await pending; });
  expect(result.current.threads[0].name).toBe("later server name");
});
