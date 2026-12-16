import { describe, expect, it, vi } from "vitest";
import { AppServerClient, REVERSE_REQUEST_DISMISSED } from "./appServerClient";
import { FakeTransport } from "./appServerClientTestSupport";

describe("AppServerClient", () => {
  it("does not resurrect a process that exits during initialized", async () => {
    class ExitingTransport extends FakeTransport {
      override async send(line: string) {
        await super.send(line);
        if (this.startCount === 1 && JSON.parse(line).method === "initialized") this.emitStopped();
      }
    }
    const transport = new ExitingTransport();
    const client = new AppServerClient(transport);
    await expect(client.start()).rejects.toThrow("初始化期间退出");
    expect(client.connectionStatus).toBe("stopped");
    expect(client.serverInfo).toBeNull();
    await client.start();
    expect(transport.startCount).toBe(2);
    expect(client.connectionStatus).toBe("ready");
  });
  it("blocks new execution and refuses switching with an execution request in flight", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const release = client.pauseExecution();
    await expect(client.request("turn/start", {})).rejects.toThrow("运行环境正在切换");
    release();
    const pending = client.request("turn/start", {});
    expect(() => client.pauseExecution()).toThrow("正在提交");
    const request = transport.sent[transport.sent.length - 1];
    transport.emit({ id: request?.id, result: {} });
    await pending;
    client.pauseExecution()();
  });
  it("deduplicates concurrent starts and performs one handshake", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);

    await Promise.all([client.start(), client.start(), client.start()]);

    expect(transport.startCount).toBe(1);
    expect(transport.sent.filter((message) => message.method === "initialize")).toEqual([
      expect.objectContaining({
        params: expect.objectContaining({
          clientInfo: { name: "xizhou", title: "栖舟", version: expect.any(String) },
          capabilities: {
            experimentalApi: true,
            requestAttestation: false,
            mcpServerOpenaiFormElicitation: true,
          },
        }),
      }),
    ]);
    expect(transport.sent.filter((message) => message.method === "initialized")).toHaveLength(1);
    expect(client.connectionStatus).toBe("ready");
    expect(client.serverInfo?.codexHome).toBe("C:\\app\\codex-home");
  });

  it("does not stop a process when startup was denied before acquiring it", async () => {
    const transport = new FakeTransport();
    vi.spyOn(transport, "start").mockRejectedValueOnce(new Error("执行核心正忙"));
    const client = new AppServerClient(transport);
    await expect(client.start()).rejects.toThrow("执行核心正忙");
    expect(transport.stopCount).toBe(0);
    await client.start();
    await client.stop();
    expect(transport.stopCount).toBe(1);
  });

  it("returns to stopped after transport listener setup fails", async () => {
    class FailingListenerTransport extends FakeTransport {
      shouldFail = true;

      override async onMessage(handler: Parameters<FakeTransport["onMessage"]>[0]) {
        if (this.shouldFail) throw new Error("listener setup failed");
        return super.onMessage(handler);
      }
    }

    const transport = new FailingListenerTransport();
    const client = new AppServerClient(transport);

    await expect(client.start()).rejects.toThrow("listener setup failed");
    expect(client.connectionStatus).toBe("stopped");

    transport.shouldFail = false;
    await expect(client.start()).resolves.toBeUndefined();
    expect(client.connectionStatus).toBe("ready");
  });

  it("matches responses to pending requests", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const responsePromise = client.request<{ ok: boolean }>("test/read", { value: 1 });
    const request = transport.sent[transport.sent.length - 1];
    transport.emit({ id: request?.id, result: { ok: true } });

    await expect(responsePromise).resolves.toEqual({ ok: true });
  });

  it("uses the resume page first and only requests the remaining history from its cursor", async () => {
    const { resumeWithHistory } = await import("./threadHistoryClient");
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const pending = resumeWithHistory(client, "thread-1");
    const request = transport.sent[transport.sent.length - 1];
    expect(request.params).toEqual({ threadId: "thread-1", excludeTurns: true,
      initialTurnsPage: { sortDirection: "desc", itemsView: "full", limit: 200 } });
    transport.emit({ id: request.id, result: { thread: { id: "thread-1" }, activePermissionProfile: { id: ":workspace" },
      initialTurnsPage: { data: [{ id: "new" }], nextCursor: "older" } } });
    await Promise.resolve();
    const next = transport.sent[transport.sent.length - 1];
    expect(next.params).toMatchObject({ cursor: "older", limit: 199 });
    transport.emit({ id: next.id, result: { data: [{ id: "old" }], nextCursor: null } });
    await expect(pending).resolves.toMatchObject({ thread: { turns: [{ id: "old" }, { id: "new" }] },
      permissions: { activePermissionProfile: { id: ":workspace" } } });
  });

  it("hydrates the newest history and restores chronological order", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const historyPromise = client.readThreadWithHistory("thread-1", 2);
    const metadataRequest = transport.sent[transport.sent.length - 1];
    expect(metadataRequest?.params).toEqual({ threadId: "thread-1", includeTurns: false });
    transport.emit({ id: metadataRequest?.id, result: { thread: { id: "thread-1", turns: [], preview: "", ephemeral: false } } });
    await Promise.resolve();
    const turnsRequest = transport.sent[transport.sent.length - 1];
    expect(turnsRequest?.method).toBe("thread/turns/list");
    expect(turnsRequest?.params).toEqual(expect.objectContaining({ threadId: "thread-1", sortDirection: "desc", itemsView: "full", limit: 2 }));
    transport.emit({ id: turnsRequest?.id, result: { data: [{ id: "turn-2" }, { id: "turn-1" }], nextCursor: "older", backwardsCursor: null } });
    await expect(historyPromise).resolves.toMatchObject({ thread: { id: "thread-1", turns: [{ id: "turn-1" }, { id: "turn-2" }] } });
    expect(transport.sent.filter((message) => message.method === "thread/turns/list")).toHaveLength(1);
  });

  it("loads only the latest 200 turns across descending pages", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const pending = client.readThreadWithHistory("thread-1");
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: { thread: { id: "thread-1", turns: [] } } });
    await Promise.resolve();
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: {
      data: Array.from({ length: 100 }, (_, index) => ({ id: `turn-${300 - index}` })), nextCursor: "page-2",
    } });
    await Promise.resolve();
    expect(transport.sent[transport.sent.length - 1]?.params).toMatchObject({ cursor: "page-2", limit: 100, sortDirection: "desc" });
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: {
      data: Array.from({ length: 100 }, (_, index) => ({ id: `turn-${200 - index}` })), nextCursor: "page-3",
    } });
    const response = await pending;
    expect(response.thread.turns.map((turn) => turn.id)).toEqual(Array.from({ length: 200 }, (_, index) => `turn-${101 + index}`));
    expect(transport.sent.filter((message) => message.method === "thread/turns/list")).toHaveLength(2);
  });

  it("preserves chronological order across three descending pages", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const pending = client.readThreadWithHistory("thread-1", 5);
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: { thread: { id: "thread-1", turns: [] } } });
    await Promise.resolve();
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: { data: [{ id: "turn-9" }, { id: "turn-8" }], nextCursor: "page-2" } });
    await Promise.resolve();
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: { data: [{ id: "turn-7" }, { id: "turn-6" }], nextCursor: "page-3" } });
    await Promise.resolve();
    transport.emit({ id: transport.sent[transport.sent.length - 1]?.id, result: { data: [{ id: "turn-5" }, { id: "turn-4" }], nextCursor: "page-4" } });
    const response = await pending;
    expect(response.thread.turns.map((turn) => turn.id)).toEqual(["turn-5", "turn-6", "turn-7", "turn-8", "turn-9"]);
  });

  it("exposes native live settings and queue requests without creating a thread", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const settingsPromise = client.updateThreadSettings({ threadId: "thread-1", model: "gpt-5.6-sol", effort: "high" });
    const settingsRequest = transport.sent[transport.sent.length - 1];
    expect(settingsRequest?.method).toBe("thread/settings/update");
    transport.emit({ id: settingsRequest?.id, result: {} });
    await settingsPromise;
    const queuePromise = client.addQueuedSubmission({ threadId: "thread-1", clientUserMessageId: "client-1", input: [{ type: "text", text: "queued", text_elements: [] }] });
    const queueRequest = transport.sent[transport.sent.length - 1];
    expect(queueRequest?.method).toBe("thread/queue/add");
    transport.emit({ id: queueRequest?.id, result: { queuedSubmission: { id: "queued-1", clientUserMessageId: "client-1", input: [] } } });
    await expect(queuePromise).resolves.toMatchObject({ queuedSubmission: { id: "queued-1" } });
  });

  it("subscribes to app-server stderr logs and disposes the transport listener", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const lines: string[] = [];
    const disposedHandler = vi.fn();
    client.onLog(disposedHandler)();
    client.onLog((line) => lines.push(line));
    await client.start();

    transport.emitLog("first line");
    await client.stop();
    transport.emitLog("ignored after stop");

    expect(lines).toEqual(["first line"]);
    expect(disposedHandler).not.toHaveBeenCalled();
  });

  it("times out requests that never receive a response", async () => {
    vi.useFakeTimers();
    try {
      const transport = new FakeTransport();
      const client = new AppServerClient(transport, 50);
      await client.start();

      const responsePromise = client.request("test/hang");
      const assertion = expect(responsePromise).rejects.toThrow("app-server 请求超时：test/hang");
      await vi.advanceTimersByTimeAsync(51);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects every pending request when the process stops", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const first = client.request("test/first");
    const second = client.request("test/second");
    transport.emitStopped();

    await expect(first).rejects.toThrow("app-server 意外退出（等待：test/first）");
    await expect(second).rejects.toThrow("app-server 意外退出（等待：test/second）");
    expect(client.connectionStatus).toBe("stopped");
  });

  it("ignores a delayed stop event from an earlier process generation", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const previousProcess = transport.startedProcesses[0];

    await client.stop();
    await client.start();
    transport.emitStopped(previousProcess);

    expect(client.connectionStatus).toBe("ready");
    expect(client.serverInfo?.codexHome).toBe("C:\\app\\codex-home");
  });

  it("ignores delayed protocol and log output from an earlier process generation", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const notifications: unknown[] = [];
    const logs: string[] = [];
    client.onNotification("test/event", (params) => notifications.push(params));
    client.onLog((line) => logs.push(line));
    await client.start();
    const previousProcess = transport.startedProcesses[0];

    await client.stop();
    await client.start();
    transport.emit({ method: "test/event", params: { source: "old" } }, previousProcess);
    transport.emitLog("old log", previousProcess);
    transport.emit({ method: "test/event", params: { source: "current" } });
    transport.emitLog("current log");

    expect(notifications).toEqual([{ source: "current" }]);
    expect(logs).toEqual(["current log"]);
  });

  it("reports malformed protocol messages instead of silently dropping them", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const errors: string[] = [];
    client.onProtocolError((error) => errors.push(error.message));
    await client.start();

    transport.emit("not-json");

    expect(errors).toEqual([expect.stringContaining("无法解析 app-server 消息")]);
  });

  it("answers reverse requests through the registered handler", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    client.onReverseRequest("test/approval", async () => ({ decision: "accept" }));

    transport.emit({ id: "server-1", method: "test/approval", params: { value: 1 } });

    await vi.waitFor(() => {
      expect(transport.sent).toContainEqual({ id: "server-1", result: { decision: "accept" } });
    });
  });

  it("passes the server request id to reverse handlers and can dismiss stale requests", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    const handler = vi.fn(async (): Promise<typeof REVERSE_REQUEST_DISMISSED> => REVERSE_REQUEST_DISMISSED);
    await client.start();
    client.onReverseRequest("test/input", handler);

    transport.emit({ id: "request-42", method: "test/input", params: { question: "value" } });

    await vi.waitFor(() => expect(handler).toHaveBeenCalledWith({ question: "value" }, "request-42"));
    expect(transport.sent.some((message) => message.id === "request-42")).toBe(false);
  });

  it("does not let an older reverse-request disposer remove a replacement handler", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const first = client.onReverseRequest("test/approval", async () => ({ decision: "old" }));
    client.onReverseRequest("test/approval", async () => ({ decision: "new" }));
    first();

    transport.emit({ id: "server-2", method: "test/approval", params: {} });

    await vi.waitFor(() => {
      expect(transport.sent).toContainEqual({ id: "server-2", result: { decision: "new" } });
    });
  });

  it("uses stable app-server methods for P0 workspace and thread operations", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const search = client.fuzzyFileSearch({
      query: "App",
      roots: ["C:\\work"],
      cancellationToken: "composer",
    });
    const searchRequest = transport.sent[transport.sent.length - 1];
    expect(searchRequest).toMatchObject({ method: "fuzzyFileSearch" });
    transport.emit({ id: searchRequest.id, result: { files: [] } });
    await expect(search).resolves.toEqual({ files: [] });

    const directory = client.readDirectory({ path: "C:\\work" });
    const directoryRequest = transport.sent[transport.sent.length - 1];
    expect(directoryRequest).toMatchObject({
      method: "fs/readDirectory",
      params: { path: "C:\\work" },
    });
    transport.emit({ id: directoryRequest.id, result: { entries: [] } });
    await expect(directory).resolves.toEqual({ entries: [] });

    const file = client.readFile({ path: "C:\\work\\README.md" });
    const fileRequest = transport.sent[transport.sent.length - 1];
    expect(fileRequest).toMatchObject({
      method: "fs/readFile",
      params: { path: "C:\\work\\README.md" },
    });
    transport.emit({ id: fileRequest.id, result: { dataBase64: "IyBSRUFETUU=" } });
    await expect(file).resolves.toEqual({ dataBase64: "IyBSRUFETUU=" });

    const watch = client.watchPath({ watchId: "watch-1", path: "C:\\work" });
    const watchRequest = transport.sent[transport.sent.length - 1];
    expect(watchRequest).toMatchObject({
      method: "fs/watch",
      params: { watchId: "watch-1", path: "C:\\work" },
    });
    transport.emit({ id: watchRequest.id, result: { path: "C:\\work" } });
    await expect(watch).resolves.toEqual({ path: "C:\\work" });

    const unwatch = client.unwatchPath({ watchId: "watch-1" });
    const unwatchRequest = transport.sent[transport.sent.length - 1];
    expect(unwatchRequest).toMatchObject({
      method: "fs/unwatch",
      params: { watchId: "watch-1" },
    });
    transport.emit({ id: unwatchRequest.id, result: {} });
    await expect(unwatch).resolves.toEqual({});

    const archive = client.archiveThread({ threadId: "thread-1" });
    const archiveRequest = transport.sent[transport.sent.length - 1];
    expect(archiveRequest).toMatchObject({
      method: "thread/archive",
      params: { threadId: "thread-1" },
    });
    transport.emit({ id: archiveRequest.id, result: {} });
    await expect(archive).resolves.toEqual({});

    const pin = client.moveThreadToSection({
      threadId: "thread-1",
      sectionId: "01984de2-8f74-7c91-a3b2-5c5e937cf318",
    });
    const pinRequest = transport.sent[transport.sent.length - 1];
    expect(pinRequest).toMatchObject({
      method: "thread/section/move",
      params: {
        threadId: "thread-1",
        sectionId: "01984de2-8f74-7c91-a3b2-5c5e937cf318",
      },
    });
    transport.emit({ id: pinRequest.id, result: {} });
    await expect(pin).resolves.toEqual({});
  });

  it("uses native v2 methods for thread, model, review, steering, and MCP workflows", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const read = client.readThread({ threadId: "thread-1", includeTurns: true });
    let request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "thread/read", params: { threadId: "thread-1", includeTurns: true } });
    transport.emit({ id: request.id, result: { thread: { id: "thread-1" } } });
    await read;

    const fork = client.forkThread({ threadId: "thread-1", ephemeral: false });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "thread/fork", params: { threadId: "thread-1", ephemeral: false } });
    transport.emit({ id: request.id, result: { thread: { id: "thread-2" } } });
    await fork;

    const models = client.listModels({ cursor: null, limit: 100 });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "model/list", params: { cursor: null, limit: 100 } });
    transport.emit({ id: request.id, result: { data: [], nextCursor: null } });
    await models;

    const providers = client.listModelProviders();
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "modelProvider/list", params: {} });
    transport.emit({ id: request.id, result: { defaultProviderId: "test", data: [{ id: "test" }] } });
    await providers;

    const mark = client.updateReadState({ threadId: "thread-1", operation: { type: "read" }, expectedRevision: "r1" });
    request = transport.sent[transport.sent.length - 1];
    expect(request.method).toBe("thread/readState/update");
    expect(request.params).toEqual({ threadId: "thread-1", operation: { type: "read" }, expectedRevision: "r1" });
    transport.emit({ id: request.id, result: { readState: { firstUnread: null, revision: "r2" } } });
    await mark;

    const review = client.startReview({ threadId: "thread-1", target: { type: "uncommittedChanges" } });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "review/start" });
    expect(request.params).toEqual({ threadId: "thread-1", target: { type: "uncommittedChanges" } });
    transport.emit({ id: request.id, result: { turn: { id: "turn-review" }, reviewThreadId: "thread-1" } });
    await review;

    const steer = client.steerTurn({ threadId: "thread-1", expectedTurnId: "turn-1", input: [] });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "turn/steer", params: { threadId: "thread-1", expectedTurnId: "turn-1", input: [] } });
    transport.emit({ id: request.id, result: { turnId: "turn-1" } });
    await steer;

    const login = client.loginMcpServer({ name: "docs", threadId: "thread-1" });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "mcpServer/oauth/login", params: { name: "docs", threadId: "thread-1" } });
    transport.emit({ id: request.id, result: { authorizationUrl: "https://example.test/oauth" } });
    await login;

    const reload = client.reloadMcpServers();
    request = transport.sent[transport.sent.length - 1];
    expect(request).toEqual(expect.objectContaining({ method: "config/mcpServer/reload" }));
    expect(request.params).toBeUndefined();
    transport.emit({ id: request.id, result: {} });
    await reload;

    const resource = client.readMcpResource({ server: "docs", uri: "docs://readme", threadId: "thread-1" });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "mcpServer/resource/read", params: { server: "docs", uri: "docs://readme", threadId: "thread-1" } });
    transport.emit({ id: request.id, result: { contents: [] } });
    await resource;

    const unsubscribe = client.unsubscribeThread({ threadId: "thread-1" });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "thread/unsubscribe", params: { threadId: "thread-1" } });
    transport.emit({ id: request.id, result: { status: "notLoaded" } });
    await unsubscribe;

    const unarchive = client.unarchiveThread({ threadId: "thread-1" });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "thread/unarchive", params: { threadId: "thread-1" } });
    transport.emit({ id: request.id, result: { thread: { id: "thread-1" } } });
    await unarchive;

    const profiles = client.listPermissionProfiles({ cwd: "C:\\work" });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "permissionProfile/list", params: { cwd: "C:\\work" } });
    transport.emit({ id: request.id, result: { data: [], nextCursor: null } });
    await profiles;

    const permissions = { permissions: ":workspace", approvalPolicy: "on-request", approvalsReviewer: "user" } as const;
    const start = client.startThread(permissions);
    request = transport.sent[transport.sent.length - 1];
    expect(request.params).toEqual(permissions);
    transport.emit({ id: request.id, result: {} });
    await start;
    const change = client.updateThreadSettings({ threadId: "thread-1", ...permissions });
    request = transport.sent[transport.sent.length - 1];
    expect(request.params).toEqual({ threadId: "thread-1", ...permissions });
    transport.emit({ id: request.id, result: {} });
    await change;

    const readiness = client.readWindowsSandboxReadiness();
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "windowsSandbox/readiness" });
    expect(request.params).toBeUndefined();
    transport.emit({ id: request.id, result: { status: "ready" } });
    await readiness;

    const setup = client.startWindowsSandboxSetup({ mode: "elevated", cwd: "C:\\work" });
    request = transport.sent[transport.sent.length - 1];
    expect(request).toMatchObject({ method: "windowsSandbox/setupStart", params: { mode: "elevated", cwd: "C:\\work" } });
    transport.emit({ id: request.id, result: { started: true } });
    await setup;
  });

  it("uses stable app-server methods for slash-command capabilities", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const cases = [
      { run: () => client.listSkills({ cwds: ["C:\\work"], forceReload: false }), method: "skills/list", result: { data: [] } },
      { run: () => client.listMcpServers({ detail: "toolsAndAuthOnly", limit: 100 }), method: "mcpServerStatus/list", result: { data: [], nextCursor: null } },
      { run: () => client.compactThread({ threadId: "thread-1" }), method: "thread/compact/start", result: {} },
      { run: () => client.getThreadGoal({ threadId: "thread-1" }), method: "thread/goal/get", result: { goal: null } },
      { run: () => client.setThreadGoal({ threadId: "thread-1", objective: "ship", status: "active" }), method: "thread/goal/set", result: { goal: { objective: "ship" } } },
      { run: () => client.clearThreadGoal({ threadId: "thread-1" }), method: "thread/goal/clear", result: { cleared: true } },
    ];

    for (const item of cases) {
      const promise = item.run();
      const request = transport.sent[transport.sent.length - 1];
      expect(request.method).toBe(item.method);
      transport.emit({ id: request.id, result: item.result });
      await expect(promise).resolves.toEqual(item.result);
    }
  });

  it("sends plan mode through the isolated experimental turn field", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const plan = client.startTurn(
      {
        threadId: "thread-1",
        input: [{ type: "text", text: "Plan this migration", text_elements: [] }],
        model: "gpt-test",
        effort: "high",
      },
      {
        mode: "plan",
        settings: {
          model: "gpt-test",
          reasoning_effort: "high",
          developer_instructions: null,
        },
      },
    );
    const request = transport.sent[transport.sent.length - 1];

    expect(request).toMatchObject({
      method: "turn/start",
      params: {
        threadId: "thread-1",
        collaborationMode: {
          mode: "plan",
          settings: {
            model: "gpt-test",
            reasoning_effort: "high",
            developer_instructions: null,
          },
        },
      },
    });
    transport.emit({ id: request.id, result: { turn: { id: "turn-plan" } } });
    await expect(plan).resolves.toEqual({ turn: { id: "turn-plan" } });
  });

  it("keeps default turns on the stable request shape", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();

    const turn = client.startTurn({
      threadId: "thread-1",
      input: [{ type: "text", text: "Implement this migration", text_elements: [] }],
      model: "gpt-test",
      effort: "high",
    });
    const request = transport.sent[transport.sent.length - 1];

    expect(request).toMatchObject({ method: "turn/start", params: { threadId: "thread-1" } });
    expect(request.params).not.toHaveProperty("collaborationMode");
    transport.emit({ id: request.id, result: { turn: { id: "turn-default" } } });
    await expect(turn).resolves.toEqual({ turn: { id: "turn-default" } });
  });
});
