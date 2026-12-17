// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, expect, it, vi } from "vitest";
import type { ThreadStartResponse } from "../../generated/app-server/v2/ThreadStartResponse";
import { fakeThread, fakeTurn, settings } from "./sideChatTestFixtures";
import { subscribeToSessionEvents } from "./sessionSubscriptions";
import { useAgentSession } from "./useAgentSession";

vi.mock("./sessionSubscriptions", () => ({ subscribeToSessionEvents: vi.fn(() => () => {}) }));
vi.mock("@tauri-apps/api/core", async importOriginal => ({ ...await importOriginal<typeof import("@tauri-apps/api/core")>(), invoke: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.mocked(invoke).mockReset(); });

function setup(smartTitles = true) {
  const { result } = renderHook(() => useAgentSession(settings, "workspace", "user", "C:/work", {
    theme: "dark", contentWidth: "standard", customInstructions: "unrelated", smartTitles, uiAnimations: true,
  }, false));
  const [client, events] = vi.mocked(subscribeToSessionEvents).mock.lastCall!;
  const thread = { ...fakeThread(), ephemeral: false, threadSource: null, id: "new" };
  vi.spyOn(client, "connectionStatus", "get").mockReturnValue("ready");
  vi.spyOn(client, "generation", "get").mockReturnValue(7);
  vi.spyOn(client, "readWindowsSandboxReadiness").mockResolvedValue({ status: "ready" });
  vi.spyOn(client, "listThreads").mockResolvedValue({ data: [thread], nextCursor: null, backwardsCursor: null, readStates: null });
  vi.spyOn(client, "startThread").mockResolvedValue({ thread, activePermissionProfile: { id: ":workspace" }, approvalPolicy: "on-request" } as ThreadStartResponse);
  const start = vi.spyOn(client, "startTurn").mockResolvedValue({ turn: fakeTurn("inProgress") });
  const read = vi.spyOn(client, "readThread").mockResolvedValue({ thread, readState: null });
  const write = vi.spyOn(client, "setThreadName").mockResolvedValue({});
  const finish = (status: "completed" | "failed" | "interrupted" = "completed") => events.onTurnCompleted({ threadId: thread.id, turn: fakeTurn(status) });
  const send = (text = "查宁波小吃") => act(async () => { expect(await result.current.send(text)).toBe(true); });
  return { result, send, start, events, finish, read, write, thread };
}

it("names only the first turn, even when it finishes before acknowledgement and completion repeats", async () => {
  const { start, finish, send, write, events, result } = setup();
  vi.mocked(invoke).mockResolvedValue("宁波美食");
  start.mockImplementationOnce(async () => { finish(); finish(); return { turn: fakeTurn("inProgress") }; });
  await send("🥟".repeat(210));
  expect(invoke).toHaveBeenCalledWith("generate_thread_title", { generation: 7, model: settings.modelId, text: "🥟".repeat(160) });
  expect(write).toHaveBeenCalledWith({ threadId: "new", name: "宁波美食" });
  act(() => events.onThreadName({ threadId: "new", threadName: "宁波美食" }));
  expect(result.current.thread?.name).toBe("宁波美食");
  await send("再推荐几家");
  await act(async () => finish());
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(1);
});

it.each(["failed", "interrupted", "disabled"] as const)("does not defer naming to a later turn: %s", async reason => {
  const { send, finish } = setup(reason !== "disabled");
  await send();
  await act(async () => finish(reason === "disabled" ? "completed" : reason));
  await send();
  await act(async () => finish());
  expect(invoke).not.toHaveBeenCalled();
});

it("does not retry a failed request or report it as a conversation failure", async () => {
  const { send, finish, write, result } = setup();
  vi.mocked(invoke).mockRejectedValue(new Error("timeout"));
  await send();
  await act(async () => finish());
  await act(async () => finish());
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(write).not.toHaveBeenCalled();
  expect(result.current.error).toBe("");
});

it.each(["manual", "stopped", "existing"])("ignores a late title after %s", async reason => {
  const { send, finish, write, read, thread, result, events } = setup();
  let resolve!: (name: string) => void;
  vi.mocked(invoke).mockReturnValue(new Promise(done => { resolve = done; }));
  await send();
  await act(async () => finish());
  expect(invoke).toHaveBeenCalledTimes(1);
  await act(async () => {
    if (reason === "manual") await result.current.renameThread("new", "我的标题");
    if (reason === "stopped") events.onStopped();
    if (reason === "existing") read.mockResolvedValue({ thread: { ...thread, name: "已有标题" }, readState: null });
    resolve("生成的标题");
  });
  expect(write).toHaveBeenCalledTimes(reason === "manual" ? 1 : 0);
  if (reason === "manual") expect(write).toHaveBeenCalledWith({ threadId: "new", name: "我的标题" });
});
