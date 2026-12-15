import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { changeStorage } from "./changeStorage";
import { AppServerClient } from "./appServerClient";
import { FakeTransport } from "./appServerClientTestSupport";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const release = vi.fn();
const client = { pauseExecution: () => release, stop: vi.fn(async () => {}), connectionStatus: "ready" as const };
const change = { expected: "C:/current", path: "D:/new", migrate: true };
beforeEach(() => { vi.clearAllMocks(); });

it("stops the current Core before copying and reconnects only afterwards", async () => {
  const connect = vi.fn(async () => {});
  await changeStorage(client, change, connect);
  expect(client.stop).toHaveBeenCalledBefore(vi.mocked(invoke));
  expect(invoke).toHaveBeenCalledWith("set_codex_home", change);
  expect(invoke).toHaveBeenCalledBefore(connect);
  expect(connect).toHaveBeenCalledBefore(release);
});

it("recovers without overwriting settings after copy failure", async () => {
  vi.mocked(invoke).mockRejectedValueOnce(new Error("不足"));
  const connect = vi.fn(async () => {});
  await expect(changeStorage(client, change, connect)).rejects.toThrow("不足");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(connect).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
});

it("switches back without merging if the new Core cannot read history", async () => {
  const connect = vi.fn(async () => {}).mockRejectedValueOnce(new Error("历史读取失败"));
  await expect(changeStorage(client, change, connect)).rejects.toThrow("已重新连接原目录");
  expect(invoke).toHaveBeenLastCalledWith("set_codex_home", { expected: null, migrate: false, path: change.expected });
  expect(connect).toHaveBeenCalledTimes(2);
});

it("rebases only pasted images from known original homes in resumed history", async () => {
  const transport = new FakeTransport();
  const runtime = new AppServerClient(transport);
  await runtime.start();
  Object.assign(transport.startedProcesses[0], { previousHomes: ["D:/Old"] });
  const resumed = runtime.resumeThread({ threadId: "sample" });
  const paths = [String.raw`\\?\D:\old\attachments\pasted-123.png`, "D:/other/attachments/pasted-123.png", "D:/old/attachments/project.png"];
  transport.emit({ id: transport.sent[transport.sent.length-1].id, result: { thread: { turns: [{ items: [{ type: "userMessage", content: paths.map(path => ({ type: "localImage", path })) }] }] } } });
  expect((await resumed).thread.turns[0].items[0]).toMatchObject({ content: [{ path: String.raw`C:\app\codex-home\attachments\pasted-123.png` }, { path: paths[1] }, { path: paths[2] }] });
  await runtime.stop();
});
