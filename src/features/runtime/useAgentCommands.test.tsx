// @vitest-environment happy-dom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppServerClient } from "./appServerClient";
import { useAgentCommands } from "./useAgentCommands";

describe("useAgentCommands", () => {
  it("resolves profiles in the project and preserves denied entries across pages", async () => {
    const listPermissionProfiles = vi.fn().mockResolvedValueOnce({ data: [], nextCursor: "more" })
      .mockResolvedValueOnce({ data: [{ id: ":workspace", allowed: false }], nextCursor: null });
    const client = { listPermissionProfiles } as unknown as AppServerClient;
    const { result } = renderHook(() => useAgentCommands(async () => client, vi.fn(), () => null, "C:/project", vi.fn(), vi.fn()));
    await expect(result.current.listPermissionProfiles()).resolves.toEqual([{ id: ":workspace", allowed: false }]);
    expect(listPermissionProfiles).toHaveBeenLastCalledWith({ cwd: "C:/project", cursor: "more", limit: 100 });
  });

  it("scopes every model page to the active provider and refuses an unknown default", async () => {
    const listModelProviders = vi.fn().mockResolvedValueOnce({ defaultProviderId: "p", data: [{ id: "p" }] })
      .mockResolvedValueOnce({ defaultProviderId: "missing", data: [] });
    const listModels = vi.fn().mockResolvedValueOnce({ data: [1], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [2], nextCursor: null });
    const client = { listModelProviders, listModels } as unknown as AppServerClient;
    const { result } = renderHook(() => useAgentCommands(async () => client, vi.fn(), () => null, null, vi.fn(), vi.fn()));
    await expect(result.current.listModels()).resolves.toEqual([1, 2]);
    await expect(result.current.listModels()).rejects.toThrow("当前渠道");
    expect(listModels.mock.calls).toEqual([[{ modelProvider: "p", cursor: null, limit: 100 }], [{ modelProvider: "p", cursor: "next", limit: 100 }]]);
  });

  it("marks manual compaction as a non-steerable active operation", async () => {
    const client = {
      compactThread: vi.fn(async () => ({})),
    } as unknown as AppServerClient;
    const markThreadRunning = vi.fn();
    const markThreadStopped = vi.fn();
    const { result } = renderHook(() => useAgentCommands(
      vi.fn(async () => client),
      vi.fn(async () => ({ client, threadId: "thread-a" })),
      vi.fn(() => "thread-a"),
      "C:\\work",
      markThreadRunning,
      markThreadStopped,
    ));

    await act(async () => {
      await result.current.compactThread();
    });

    expect(client.compactThread).toHaveBeenCalledWith({ threadId: "thread-a" });
    expect(markThreadRunning).toHaveBeenCalledWith("thread-a", null, "compact");
    expect(markThreadStopped).not.toHaveBeenCalled();
  });

  it("clears the compact state when app-server rejects the request", async () => {
    const client = {
      compactThread: vi.fn(async () => { throw new Error("compact failed"); }),
    } as unknown as AppServerClient;
    const markThreadRunning = vi.fn();
    const markThreadStopped = vi.fn();
    const { result } = renderHook(() => useAgentCommands(
      vi.fn(async () => client),
      vi.fn(async () => ({ client, threadId: "thread-a" })),
      vi.fn(() => "thread-a"),
      "C:\\work",
      markThreadRunning,
      markThreadStopped,
    ));

    await expect(result.current.compactThread()).rejects.toThrow("compact failed");
    expect(markThreadRunning).toHaveBeenCalledWith("thread-a", null, "compact");
    expect(markThreadStopped).toHaveBeenCalledWith("thread-a");
  });
});
