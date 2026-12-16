// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RpcResponseError, type AppServerClient } from "./appServerClient";
import type { ThreadQueueListResponse } from "../../generated/app-server/v2/ThreadQueueListResponse";
import { useNativeQueue } from "./useNativeQueue";
import { watchActivity } from "../../plugins/workspaceActivity";

afterEach(cleanup);
const input = { text: "keep me", mentions: [], skills: [], collaborationMode: "default" as const };

function setup() {
  let finishAdd!: () => void;
  let data: ThreadQueueListResponse["data"] = [];
  const client = {
    listQueuedSubmissions: vi.fn(async () => ({ data, nextCursor: null })),
    addQueuedSubmission: vi.fn((params: { clientUserMessageId: string }) => new Promise((resolve) => {
      finishAdd = () => {
        const item = { id: "native", responsesapiClientMetadata: null, clientUserMessageId: params.clientUserMessageId, input: [{ type: "text" as const, text: input.text, text_elements: [] }] };
        data = [item]; resolve({ queuedSubmission: item });
      };
    })),
    deleteQueuedSubmission: vi.fn(async () => { data = []; return { deleted: true }; }),
    startQueuedSubmission: vi.fn(async () => ({})),
  };
  const setError = vi.fn();
  const hook = renderHook((codexHome: string) => useNativeQueue({ codexHome, ensureConnected: async () => client as unknown as AppServerClient, setError }), { initialProps: "home-a" });
  return { ...hook, client, setError, finishAdd: () => finishAdd() };
}

it("retains an unconfirmed add across snapshots without resending, then reconciles by client id", async () => {
  const { result, client } = setup();
  client.addQueuedSubmission.mockRejectedValueOnce(new Error("timeout"));
  const message = { ...input, images: [{ name: "image", path: "C:/image.png" }] };
  await act(async () => { result.current.add("t", message); });
  const pending = result.current.get("t")[0];
  expect(pending).toMatchObject({ ...message, addFailure: "unknown" });
  await act(async () => { expect(await result.current.start("t")).toBe(false); });
  expect(client.startQueuedSubmission).not.toHaveBeenCalled();
  client.listQueuedSubmissions.mockResolvedValueOnce({ data: [{ id: "server", responsesapiClientMetadata: null, clientUserMessageId: pending.id, input: [] }], nextCursor: null });
  await act(() => result.current.refresh("t"));
  expect(result.current.get("t")).toEqual([{ ...message, id: pending.id, serverId: "server" }]);
});

it("waits for add acknowledgement before cancelling and keeps pending input across snapshots", async () => {
  const receive = vi.fn();
  const stop = watchActivity(["undo"], receive);
  const { result, client, finishAdd } = setup();
  await act(async () => { expect(result.current.add("t", input)).toBe(true); });
  const id = result.current.get("t")[0].id;
  await act(async () => { await result.current.refresh("t"); });
  expect(result.current.get("t")).toHaveLength(1);
  let cancel!: Promise<void>;
  act(() => { cancel = result.current.remove("t", id); });
  expect(result.current.get("t")).toHaveLength(1);
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
  expect(receive).not.toHaveBeenCalled();
  await act(async () => { finishAdd(); await cancel; });
  stop();
  expect(receive).toHaveBeenCalledExactlyOnceWith("undo");
  expect(client.deleteQueuedSubmission).toHaveBeenCalledWith({ threadId: "t", queuedSubmissionId: "native" });
  expect(result.current.get("t")).toEqual([]);
});

it("retains the queued input when deletion fails and allows retry", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  const id = result.current.get("t")[0].id;
  client.deleteQueuedSubmission.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { await expect(result.current.remove("t", id)).rejects.toThrow("offline"); });
  expect(result.current.get("t")[0].text).toBe(input.text);
  await act(async () => { await result.current.remove("t", id); });
  expect(result.current.get("t")).toEqual([]);
});

it("does not claim successful cancellation when Core reports the item already left the queue", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  client.deleteQueuedSubmission.mockResolvedValueOnce({ deleted: false });
  await act(async () => { await expect(result.current.remove("t", result.current.get("t")[0].id)).rejects.toThrow("可能已开始执行"); });
});

it("ignores add responses after reset and never deletes on the new runtime", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  let cancel!: Promise<void>;
  act(() => { cancel = result.current.remove("t", result.current.get("t")[0].id); result.current.clear(); });
  await act(async () => { finishAdd(); await expect(cancel).rejects.toThrow("Runtime 已重置"); });
  expect(result.current.get("t")).toEqual([]);
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
});

it("invalidates a thread when it is cleared while add is pending", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("closed-thread", input); });
  act(() => result.current.clearThread("closed-thread"));
  await act(async () => { finishAdd(); });
  expect(result.current.get("closed-thread")).toEqual([]);
  expect(client.listQueuedSubmissions).not.toHaveBeenCalledWith({ threadId: "closed-thread" });
});

it("keeps a failed native start visible and prevents duplicate start requests", async () => {
  const { result, client, finishAdd, setError } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  let fail!: (error: Error) => void;
  client.startQueuedSubmission.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  let first!: Promise<boolean>;
  act(() => { first = result.current.start("t"); });
  await waitFor(() => expect(client.startQueuedSubmission).toHaveBeenCalledOnce());
  await act(async () => { expect(await result.current.start("t")).toBe(false); fail(new Error("busy")); expect(await first).toBe(false); });
  expect(result.current.get("t")).toHaveLength(1);
  expect(setError).toHaveBeenCalledWith(expect.stringContaining("busy"));
});
it("allows local recovery after rejection without deleting anything on the server", async () => {
  const { result, client } = setup();
  client.addQueuedSubmission.mockRejectedValueOnce(new RpcResponseError("busy"));
  await act(async () => { result.current.add("t", input); });
  const failed = result.current.get("t")[0];
  expect(failed).toMatchObject({ ...input, addFailure: "rejected" });
  await act(() => result.current.remove("t", failed.id));
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
  expect(result.current.get("t")).toEqual([]);
});
it("keeps a pending local copy on disconnect but never carries it to another home", async () => {
  const { result, rerender, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  act(() => result.current.clear(true));
  rerender("");
  await act(async () => { finishAdd(); });
  rerender("home-a");
  act(() => result.current.clearThread("t", true));
  expect(result.current.get("t")[0]).toMatchObject({ ...input, addFailure: "unknown" });
  rerender("home-b");
  expect(result.current.get("t")).toEqual([]);
});
