import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const root = resolve(import.meta.dirname, "../..");
const runtime = resolve(process.argv[2] ?? join(root, "src-tauri/binaries/codex-x86_64-pc-windows-msvc.exe"));
const legacyRuntime = process.argv[3] && resolve(process.argv[3]);
const testMxc = process.env.XIZHOU_TEST_MXC === "1";
const home = await mkdtemp(join(tmpdir(), "cs-runtime-upgrade-"));
const requests = [];
let hold = false;
const gateway = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    if (!request.url.endsWith("/responses")) { response.writeHead(404); response.end(); return; }
    requests.push(JSON.parse(body));
    if (hold) return;
    const id = `probe-${requests.length}`;
    const item = { id: `${id}-message`, type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Local probe answer." }] };
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of [
      { type: "response.created", response: { id, status: "in_progress", output: [] } },
      { type: "response.output_item.added", output_index: 0, item },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response: { id, status: "completed", output: [item], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } },
    ]) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    response.end();
  });
});
await new Promise((done) => gateway.listen(0, "127.0.0.1", done));
const providerArgs = [
  "-c", 'model="gpt-6-sol"',
  "-c", 'model_provider="upgrade_probe"',
  "-c", 'model_providers.upgrade_probe.name="Local upgrade probe"',
  "-c", `model_providers.upgrade_probe.base_url="http://127.0.0.1:${gateway.address().port}/v1"`,
  "-c", 'model_providers.upgrade_probe.env_key="OPENAI_API_KEY"',
  "-c", 'model_providers.upgrade_probe.wire_api="responses"',
  "-c", "model_providers.upgrade_probe.requires_openai_auth=false",
];
const env = { ...process.env, CODEX_HOME: home, OPENAI_API_KEY: "local-probe-only" };
delete env.CODEX_WINDOWS_REGISTERED_CORE;
const initialTurnsPage = { itemsView: "full", sortDirection: "desc", limit: 200 };
let client;
async function connect(binary, overrides = []) {
  const features = binary === runtime ? ["-c", "features.code_mode_host=true", "-c", "features.background_paginated_rollout_migration=true"] : [];
  if (binary === runtime && process.platform === "win32") features.push("-c", "features.prefer_mxc=true");
  const child = spawn(binary, ["app-server", "--stdio", ...providerArgs, ...features, ...overrides], { cwd: home, env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const pending = new Map();
  const events = [];
  let nextId = 0;
  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    const waiter = pending.get(message.id);
    if (waiter) {
      clearTimeout(waiter.timer);
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(`${waiter.method}: ${JSON.stringify(message.error)}`));
      else waiter.resolve(message.result);
    } else if (message.method) events.push(message);
  });
  child.on("exit", () => {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error(`Runtime exited during ${p.method}`)); }
    pending.clear();
  });
  const rpc = (method, params) => new Promise((resolveRequest, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 30000);
    pending.set(id, { method, resolve: resolveRequest, reject, timer });
    child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
  });
  const connection = {
    rpc, events,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) { const exited = once(child, "exit"); child.stdin.end(); const timer = setTimeout(() => child.kill(), 3000); await exited; clearTimeout(timer); }
    },
  };
  client = connection;
  await rpc("initialize", { clientInfo: { name: "cs-upgrade-probe", version: "1" }, capabilities: { experimentalApi: true, requestAttestation: false } });
  child.stdin.write(`${JSON.stringify({ method: "initialized" })}\n`);
  return connection;
}
async function waitEvent(method, predicate) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const event = client.events.find((entry) => entry.method === method && predicate(entry.params));
    if (event) return event.params;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`Timeout waiting for ${method}`);
}
const input = (text) => [{ type: "text", text, text_elements: [] }];
async function turn(threadId, text, options = {}) {
  const { turn: started } = await client.rpc("turn/start", { threadId, input: input(text), ...options });
  const completed = await waitEvent("turn/completed", (p) => p.threadId === threadId && p.turn.id === started.id);
  assert.equal(completed.turn.status, "completed");
  return started.id;
}
async function history(threadId) {
  return (await client.rpc("thread/turns/list", { threadId, sortDirection: "desc", itemsView: "full", limit: 200 })).data;
}
async function verifyMxc(label) {
  assert.equal((await client.rpc("windowsSandbox/readiness", {})).status, "ready", label);
  const folder = join(env.CODEX_HOME, ".sandbox");
  const logs = (await readdir(folder)).filter(name => /^sandbox\..*\.log$/.test(name)).sort();
  const log = await readFile(join(folder, logs.at(-1)), "utf8");
  assert.equal(log.match(/Windows sandbox selection: \w+/g)?.at(-1), "Windows sandbox selection: mxc");
  const cwd = await mkdtemp(join(root, ".xizhou-mxc-probe-"));
  try {
    const mkdirInSandbox = permissionProfile => client.rpc("command/exec", {
      command: [join(process.env.SystemRoot, "System32", "cmd.exe"), "/d", "/c", "mkdir", "sample"],
      cwd, permissionProfile, timeoutMs: 5000,
    });
    assert.notEqual((await mkdirInSandbox(":read-only")).exitCode, 0);
    await assert.rejects(stat(join(cwd, "sample")), { code: "ENOENT" });
    assert.equal((await mkdirInSandbox(":workspace")).exitCode, 0);
    assert((await stat(join(cwd, "sample"))).isDirectory());
    console.log(`PASS MXC ${label}: ready, read-only denied, workspace write succeeded`);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}
try {
  let oldThreadId;
  let backgroundThreadId;
  let defaultThreadId;
  if (legacyRuntime) {
    await connect(legacyRuntime);
    const { thread } = await client.rpc("thread/start", { cwd: home, approvalPolicy: "never", sandbox: "read-only", historyMode: "legacy" });
    oldThreadId = thread.id;
    await turn(oldThreadId, "Legacy first input");
    await turn(oldThreadId, "Legacy second input");
    const background = await client.rpc("thread/start", { cwd: home, approvalPolicy: "never", sandbox: "read-only", historyMode: "legacy" });
    backgroundThreadId = background.thread.id;
    await turn(backgroundThreadId, "Legacy background migration input");
    const defaultThread = await client.rpc("thread/start", { cwd: home, approvalPolicy: "never", sandbox: "read-only" });
    defaultThreadId = defaultThread.thread.id;
    await turn(defaultThreadId, "Previous runtime default history");
    await client.stop();
    const migration = spawn(runtime, ["migrate-rollouts", "--apply", "--json", "--thread", oldThreadId, ...providerArgs], { env, cwd: home, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    migration.stdout.on("data", (chunk) => { output += chunk; });
    migration.stderr.resume();
    const timer = setTimeout(() => migration.kill(), 30000);
    const [code] = await once(migration, "exit");
    clearTimeout(timer);
    assert.equal(code, 0, "Native legacy migration must succeed");
    assert(JSON.parse(output).outcomes.some((entry) => entry.status === "migrated"), output);
    console.log("PASS native legacy migration (isolated fixture)");
  }
  await connect(runtime);
  if (testMxc) await verifyMxc("initial home");
  if (defaultThreadId) {
    const resumed = await client.rpc("thread/resume", { threadId: defaultThreadId, excludeTurns: true, initialTurnsPage });
    assert.equal(resumed.initialTurnsPage.data.length, 1);
    const previous = await history(defaultThreadId);
    assert.equal(previous.length, 1);
    assert(previous[0].items.some((item) => item.type === "userMessage" && item.content.some((content) => content.type === "text" && content.text === "Previous runtime default history")));
    console.log("PASS previous Runtime default history preserves input after upgrade");
  }
  if (backgroundThreadId) {
    const deadline = Date.now() + 30000;
    let mode;
    do {
      mode = (await client.rpc("thread/read", { threadId: backgroundThreadId, includeTurns: false })).thread.historyMode;
      if (mode === "paginated") break;
      await new Promise((done) => setTimeout(done, 100));
    } while (Date.now() < deadline);
    assert.equal(mode, "paginated", "Native startup migration must complete");
    await client.rpc("thread/resume", { threadId: backgroundThreadId, excludeTurns: true });
    const migrated = await history(backgroundThreadId);
    assert.equal(migrated.length, 1);
    await client.rpc("thread/revert", { threadId: backgroundThreadId, beforeTurnId: migrated[0].id });
    assert.equal((await history(backgroundThreadId)).length, 0);
    console.log("PASS native background legacy migration and revert");
  }
  if (oldThreadId) {
    await client.rpc("thread/resume", { threadId: oldThreadId, excludeTurns: true });
    const turns = await history(oldThreadId);
    assert.equal(turns.length, 2);
    await client.rpc("thread/revert", { threadId: oldThreadId, beforeTurnId: turns[0].id });
    assert.equal((await history(oldThreadId)).length, 1);
    await turn(oldThreadId, "Legacy replacement input");
    assert.equal((await history(oldThreadId)).length, 2);
    console.log("PASS migrated legacy resume, pagination, revert and replacement");
  }
  const profiles = await client.rpc("permissionProfile/list", { cwd: home, cursor: null, limit: 100 });
  for (const [permissions, type] of [[":read-only", "readOnly"], [":workspace", "workspaceWrite"], [":danger-full-access", "dangerFullAccess"]]) {
    assert(profiles.data.some(profile => profile.id === permissions && profile.allowed));
    const approvalPolicy = type === "dangerFullAccess" ? "never" : "on-request";
    const created = await client.rpc("thread/start", { cwd: home, ephemeral: true, permissions, approvalPolicy, approvalsReviewer: "user" });
    assert.equal(created.activePermissionProfile.id, permissions);
    assert.equal(created.sandbox.type, type);
    assert.equal(created.approvalPolicy, approvalPolicy);
    await client.rpc("thread/unsubscribe", { threadId: created.thread.id });
  }
  const { thread } = await client.rpc("thread/start", { cwd: home, approvalPolicy: "on-request", approvalsReviewer: "user", permissions: ":workspace", historyMode: "paginated" });
  await client.rpc("thread/settings/update", { threadId: thread.id, permissions: ":read-only", approvalPolicy: "on-request", approvalsReviewer: "user" });
  await waitEvent("thread/settings/updated", p => p.threadId === thread.id && p.threadSettings.activePermissionProfile?.id === ":read-only");
  await client.rpc("thread/settings/update", { threadId: thread.id, model: "gpt-6.1-sol" });
  const switched = await waitEvent("thread/settings/updated", p => p.threadId === thread.id && p.threadSettings.model === "gpt-6.1-sol");
  assert.equal(switched.threadSettings.activePermissionProfile.id, ":read-only");
  console.log("PASS native permission profiles, settings notification and model-only change");
  assert.equal(thread.historyMode, "paginated");
  const providers = await client.rpc("modelProvider/list", {});
  const metadata = await client.rpc("fs/getMetadata", { path: runtime });
  assert.equal(metadata.sizeBytes, (await stat(runtime)).size);
  assert.equal(providers.defaultProviderId, "upgrade_probe");
  assert.equal(providers.data.find(provider => provider.id === providers.defaultProviderId)?.canEdit, false);
  const catalog = await client.rpc("model/list", { modelProvider: providers.defaultProviderId, limit: 100 });
  assert(catalog.data.length > 0);
  const { turn: started } = await client.rpc("turn/start", { threadId: thread.id, clientUserMessageId: "first-message", input: input("First input") });
  const first = started.id;
  await waitEvent("turn/completed", p => p.threadId === thread.id && p.turn.id === first);
  await client.rpc("thread/name/set", { threadId: thread.id, name: "首轮测试标题" });
  await waitEvent("thread/name/updated", p => p.threadId === thread.id && p.threadName === "首轮测试标题");
  assert.equal((await client.rpc("thread/read", { threadId: thread.id, includeTurns: false })).thread.name, "首轮测试标题");
  const saved = (await history(thread.id))[0];
  assert.equal(saved.rootTurnId, first);
  assert(saved.items.some(item => item.type === "userMessage" && item.clientId === "first-message"));
  const receipt = (await client.rpc("thread/read", { threadId: thread.id, includeTurns: false })).readState;
  assert.deepEqual(receipt?.firstUnread, { type: "turn", turnId: first });
  const mark = (type, expectedRevision) => client.rpc("thread/readState/update", { threadId: thread.id, operation: { type }, expectedRevision });
  const read = await mark("read", receipt.revision);
  assert.equal(read.readState.firstUnread, null);
  await waitEvent("thread/readState/changed", p => p.threadId === thread.id && p.readState.revision === read.readState.revision);
  await assert.rejects(mark("unread", receipt.revision));
  const unread = await mark("unread", read.readState.revision);
  assert.deepEqual(unread.readState.firstUnread, { type: "threadStart" });
  const listed = await client.rpc("thread/list", { limit: 20 });
  assert.deepEqual(listed.readStates[thread.id], unread.readState);
  for (const sectionId of ["01984de2-8f74-7c91-a3b2-5c5e937cf318", null]) {
    await client.rpc("thread/section/move", { threadId: thread.id, sectionId });
    await waitEvent("thread/section/changed", p => p.threadId === thread.id && p.sectionId === sectionId);
    const page = await client.rpc("thread/list", { includedThreadIds: [thread.id], limit: 1 });
    assert.equal(page.data[0].id, thread.id);
    assert.equal(page.data[0].section?.id ?? null, sectionId);
  }
  console.log("PASS pin/unpin notifications and indexed thread lookup");
  console.log("PASS scoped model catalog, user message ID, root turn, read receipts, revision conflict and notification");
  const last = await turn(thread.id, "Second input");
  assert.deepEqual((await history(thread.id)).map((entry) => entry.id), [last, first]);
  await client.rpc("thread/settings/update", { threadId: thread.id, effort: "high" });
  await client.rpc("thread/revert", { threadId: thread.id, beforeTurnId: last });
  assert.deepEqual((await history(thread.id)).map((entry) => entry.id), [first]);
  const replacement = await turn(thread.id, "Replacement input");
  const fork = await client.rpc("thread/fork", { threadId: thread.id, lastTurnId: first, excludeTurns: true });
  assert.equal((await history(fork.thread.id)).length, 1);
  const side = await client.rpc("thread/fork", { threadId: thread.id, lastTurnId: first, ephemeral: true, excludeTurns: true, permissions: ":read-only", approvalPolicy: "never", threadSource: "codex-shell-side-chat" });
  assert.deepEqual(side.sandbox, { type: "readOnly", networkAccess: false });
  assert.equal(side.approvalPolicy, "never");
  assert.equal(side.thread.ephemeral, true);
  assert.deepEqual(side.thread.turns, []);
  await turn(side.thread.id, "Side chat input", { model: "gpt-6.2-sol", effort: "high" });
  assert.equal(requests.at(-1).model, "gpt-6.2-sol");
  assert.equal(requests.at(-1).reasoning?.effort, "high");
  const checkMain = await turn(thread.id, "Check main model");
  assert.equal(requests.at(-1).model, "gpt-6.1-sol");
  const otherSide = await client.rpc("thread/start", { cwd: home, ephemeral: true, permissions: ":read-only", approvalPolicy: "never", threadSource: "codex-shell-side-chat" });
  await client.rpc("thread/unsubscribe", { threadId: thread.id });
  await turn(otherSide.thread.id, "Other side chat input");
  await turn(side.thread.id, "Side chat second input", { model: "gpt-6.1-sol", effort: "medium" });
  assert.equal(requests.at(-1).model, "gpt-6.1-sol");
  assert.equal(requests.at(-1).reasoning?.effort, "medium");
  const retainedInput = JSON.stringify(requests[requests.length - 1].input);
  assert(retainedInput.includes("Side chat input"), "Retained side chat must keep its earlier model context");
  assert(!retainedInput.includes("Check main model"), "Side chat must not inherit later main messages");
  assert(!retainedInput.includes("Other side chat input"), "Side chats must not mix context");
  await client.rpc("thread/unsubscribe", { threadId: otherSide.thread.id });
  await client.rpc("thread/unsubscribe", { threadId: side.thread.id });
  await client.rpc("thread/resume", { threadId: thread.id, excludeTurns: true });
  console.log("PASS retained ephemeral side chats across parent unsubscribe, independent context and continued turns");
  await client.rpc("thread/archive", { threadId: fork.thread.id });
  await client.rpc("thread/unarchive", { threadId: fork.thread.id });
  hold = true;
  const requestsBeforeHold = requests.length;
  const active = await client.rpc("turn/start", { threadId: thread.id, input: input("Held request") });
  const requestDeadline = Date.now() + 30000;
  while (requests.length === requestsBeforeHold && Date.now() < requestDeadline) {
    await new Promise((done) => setTimeout(done, 50));
  }
  assert(requests.length > requestsBeforeHold, "Held turn must reach the mock gateway before queue checks");
  const queued = await client.rpc("thread/queue/add", { threadId: thread.id, clientUserMessageId: "upgrade-queue", input: input("Queued input") });
  assert.equal((await client.rpc("thread/queue/list", { threadId: thread.id })).data[0].id, queued.queuedSubmission.id);
  await client.rpc("thread/queue/delete", { threadId: thread.id, queuedSubmissionId: queued.queuedSubmission.id });
  assert.equal((await client.rpc("thread/queue/list", { threadId: thread.id })).data.length, 0);
  await client.rpc("turn/interrupt", { threadId: thread.id, turnId: active.turn.id });
  await waitEvent("turn/completed", (p) => p.turn.id === active.turn.id);
  assert(client.events.some((event) => event.method === "thread/reverted"));
  assert(client.events.some((event) => event.method === "thread/settings/updated"));
  assert(client.events.some((event) => event.method === "thread/queue/changed"));
  hold = false;
  await client.stop();
  await connect(runtime);
  const cold = await client.rpc("thread/resume", { threadId: thread.id, excludeTurns: true, initialTurnsPage });
  assert.equal(cold.thread.name, "首轮测试标题");
  console.log("PASS native thread name notification, persistence and cold resume");
  assert.equal(cold.activePermissionProfile.id, ":read-only");
  assert.equal(cold.approvalPolicy, "on-request");
  assert.deepEqual(cold.initialTurnsPage.data.map(t => t.id), [active.turn.id, checkMain, replacement, first]);
  assert.deepEqual(cold.initialTurnsPage.data.map(t => t.id), (await history(thread.id)).map(t => t.id));
  const review = await client.rpc("review/start", { threadId: thread.id, target: { type: "custom", instructions: "Review only the input text." } });
  assert.equal(review.reviewThreadId, thread.id);
  await waitEvent("turn/completed", p => p.threadId === thread.id && p.turn.id === review.turn.id && p.turn.status === "completed");
  console.log("PASS inline review and file metadata size");
  console.log("PASS new history, revert, replacement, fork, archive, settings, queue, notifications and cold resume");
  await client.stop();
  const catalogPath = join(root, "assets/catalogs/deepseek-models.json");
  const ids = JSON.parse(await readFile(catalogPath, "utf8")).models.map(model => model.slug);
  await connect(runtime, ["-c", `model=${JSON.stringify(ids[0])}`, "-c", `model_catalog_json=${JSON.stringify(catalogPath)}`, "-c", 'web_search="disabled"']);
  const provider = await client.rpc("modelProvider/list", {});
  const deepseek = await client.rpc("model/list", { modelProvider: provider.defaultProviderId, limit: 100 });
  assert.deepEqual(deepseek.data.map(model => model.id).sort(), ids.sort());
  console.log("PASS bundled DeepSeek catalog after switching runtime configuration");
  if (process.env.XIZHOU_STORAGE_TEST_BIN) {
    await client.stop();
    const parent = await mkdtemp(join(root, ".xizhou-storage-probe-"));
    try {
      await connect(runtime);
      const { thread: sample } = await client.rpc("thread/start", { cwd: root, approvalPolicy: "never", sandbox: "read-only", historyMode: "paginated" });
      await mkdir(join(home, "attachments"), { recursive: true });
      const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
      const imagePath = join(home, "attachments/pasted-123.png");
      await writeFile(imagePath, image);
      const { turn: start } = await client.rpc("turn/start", { threadId: sample.id, input: [...input("Storage fixture"), { type: "localImage", path: imagePath }] });
      const finished = await waitEvent("turn/completed", p => p.turn.id === start.id);
      assert.equal(finished.turn.status, "completed");
      const { thread: saved } = await client.rpc("thread/read", { threadId: sample.id, includeTurns: false });
      await client.stop();
      const before = await readFile(saved.path);
      const elevated = '[windows]\nsandbox = "elevated"\n';
      if (testMxc) await writeFile(join(home, "config.toml"), elevated);
      execFileSync(process.env.XIZHOU_STORAGE_TEST_BIN, ["--exact", "codex_home::tests::migrate_probe_fixture", "--ignored"], {
        env: { ...env, XIZHOU_PROBE_SOURCE: home, XIZHOU_PROBE_PARENT: parent }, timeout: 30000, stdio: "inherit",
      });
      env.CODEX_HOME = join(parent, "Xizhou");
      await connect(runtime);
      if (testMxc) {
        await verifyMxc("migrated elevated home");
        assert.equal(await readFile(join(env.CODEX_HOME, "config.toml"), "utf8"), elevated);
      }
      const opened = await client.rpc("thread/resume", { threadId: sample.id, excludeTurns: true, initialTurnsPage });
      assert.equal(opened.initialTurnsPage.data.length, 1);
      const local = await realpath(opened.thread.path);
      assert(local.startsWith(await realpath(env.CODEX_HOME)));
      assert.deepEqual(await readFile(join(env.CODEX_HOME, "attachments/pasted-123.png")), image);
      assert.deepEqual(JSON.parse(await readFile(join(env.CODEX_HOME, ".xizhou-storage-origins.json"), "utf8")), [await realpath(home)]);
      await turn(sample.id, "New location");
      await client.stop();
      assert.deepEqual(await readFile(saved.path), before);
      assert((await stat(local)).size > before.length);
      console.log("PASS verified copy, attachments, cold resume and writes confined to new home");
      // Simulate cleaned files without removing the fixture's original data.
      for (const dir of ["sessions", "attachments"]) await rename(join(home, dir), join(home, `${dir}-backup`));
      await connect(runtime);
      const reopened = await client.rpc("thread/resume", { threadId: sample.id, excludeTurns: true, initialTurnsPage });
      assert.equal(reopened.initialTurnsPage.data.length, 2);
      assert.equal(await realpath(reopened.thread.path), local);
      await turn(sample.id, "Continue without the source files");
      await client.stop();
      console.log("PASS cold resume and follow-up without original sessions or pasted images");
    } finally {
      await client?.stop();
      await rm(parent, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  console.log(`Local mock Responses requests: ${requests.length}; no real model credentials or user sessions used.`);
} catch (error) {
  console.error(error);
  console.error(JSON.stringify(client?.events.filter((event) => event.method === "turn/completed").map((event) => ({ status: event.params.turn.status, error: event.params.turn.error })), null, 2));
  process.exitCode = 1;
} finally {
  await client?.stop();
  gateway.closeAllConnections();
  await new Promise((done) => gateway.close(done));
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
