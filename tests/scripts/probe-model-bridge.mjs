import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { mkdtemp, copyFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, basename, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { fixture } from "./bridge-fixtures.mjs";

const binaries = resolve(import.meta.dirname, "../../src-tauri/binaries");
const temp = await realpath(tmpdir());
const cwd = await mkdtemp(join(temp, "xz-bridge-check-"));
const command = "Get-Content -LiteralPath check.txt -TotalCount 1";
const env = { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, USERPROFILE: cwd, TEMP: cwd, TMP: cwd, CODEX_HOME: cwd };
const run = (name, args, extra) => spawn(join(binaries, name + "-x86_64-pc-windows-msvc.exe"), args, {
  windowsHide: true, cwd, env: { ...env, ...extra }, stdio: ["pipe", "pipe", "ignore"],
});
const protocols = ["responses", "chat", "claude", "gemini"];
const models = protocols.map(protocol => ({ id: "mock-" + protocol, protocol }));
const routes = ["/v1/responses", "/v1/chat/completions", "/v1/messages", "/v1beta/models/mock-gemini:streamGenerateContent?alt=sse"];
let calls = 0, executions = 0, approvals = 0, sequence = 0, protocol;
const turnIds = [];
let fail;
const failure = new Promise((_, reject) => { fail = reject; });
const mock = createServer((req, res) => {
  upstream(req, res).catch(error => { res.destroy(); fail(error); });
});
async function upstream(req, res) {
  assert.equal(req.url, routes[protocols.indexOf(protocol)]);
  assert.equal(protocol === "claude" ? req.headers["x-api-key"] : req.headers.authorization, protocol === "claude" ? "mock" : "Bearer mock");
  let raw = "";
  req.setEncoding("utf8");
  for await (const part of req) raw += part;
  assert.ok(raw.includes("xz_probe"), "tool not forwarded");
  if (calls === 2) assert.ok(raw.includes("Minimal upstream SSE conversations"), "file content missing");
  if (sequence > 0) assert.ok(raw.includes("first-turn"), "history lost");
  if (++calls > 3) throw new Error("unexpected additional upstream request");
  if (calls === 2) assert.ok(raw.includes("returned-" + sequence), "tool output missing");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  if (calls === 2) {
    res.end(fixture(protocol, "read_" + sequence, true, "exec_command",
      { cmd: command, login: false, sandbox_permissions: "require_escalated", justification: "Read local test fixture" }));
  } else {
    res.end(fixture(protocol, "call_" + sequence, calls === 1));
  }
}
const timeout = (p, ms = 15000) => Promise.race([p, new Promise((_, reject) => {
  setTimeout(() => reject(new Error("Timeout: " + protocol)), ms).unref();
})]);
let core, bridge;
try {
  await copyFile(join(import.meta.dirname, "bridge-fixtures.mjs"), join(cwd, "check.txt"));
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const started = performance.now();
  bridge = run("xizhou-bridge", []);
  bridge.stdin.write(JSON.stringify({ baseUrl: "http://127.0.0.1:" + mock.address().port + "/v1", key: "mock", models }) + "\n");
  const [ready] = await timeout(once(createInterface({ input: bridge.stdout }), "line"));
  const { port, token } = JSON.parse(ready);
  console.log("Bridge ready in", Math.round(performance.now() - started), "ms");
  const base = "http://127.0.0.1:" + port + "/v1";
  const blocked = await fetch(base + "/responses", { method: "POST", body: "{}" });
  assert.equal(blocked.status, 403);
  const args = ['model_provider="gateway"', 'model_providers.gateway.name="Gateway"',
    "model_providers.gateway.base_url=" + JSON.stringify(base), 'model_providers.gateway.env_key="OPENAI_API_KEY"',
    'model_providers.gateway.wire_api="responses"', "model_providers.gateway.requires_openai_auth=false",
    "model_providers.gateway.request_max_retries=0", "model_providers.gateway.stream_max_retries=0"];
  const pending = new Map();
  let next = 1, complete, finalText;
  const send = msg => core.stdin.write(JSON.stringify(msg) + "\n");
  const rpc = (method, params) => timeout(Promise.race([failure, new Promise((resolveCall, reject) => {
    const id = next++;
    pending.set(id, { resolveCall, reject });
    send({ id, method, params });
  })]));
  async function connect() {
    core = run("codex", ["app-server","--stdio", ...args.flatMap(a => ["-c", a])], { OPENAI_API_KEY: token });
    createInterface({ input: core.stdout }).on("line", line => {
      try { handleMessage(JSON.parse(line)); } catch (error) { fail(error); }
    });
    await rpc("initialize", { clientInfo: { name: "xz_bridge_probe", version: "1" }, capabilities: { experimentalApi: true } });
    send({ method: "initialized" });
  }
  function handleMessage({ id, method, params, result, error }) {
    if (method === "item/tool/call") {
      assert.equal(params.tool, "xz_probe");
      assert.equal(params.arguments.value, "call_" + sequence);
      executions++;
      send({ id, result: { success: true, contentItems: [{ type: "inputText", text: "returned-" + sequence }] } });
    } else if (method === "item/commandExecution/requestApproval") {
      assert.ok(params.command.endsWith(command) || params.command.endsWith(command + "'") || params.command.endsWith(command + '"'));
      assert.equal(resolve(params.cwd), cwd);
      assert.equal(calls, 2);
      approvals++;
      send({ id, result: { decision: "accept" } });
    } else if (method === "turn/completed") complete(params.turn);
    else if (method === "item/completed" && params.item.type === "agentMessage") finalText = params.item.text;
    else if (pending.has(id)) {
      const entry = pending.get(id);
      pending.delete(id);
      if (error) entry.reject(new Error(error.message));
      else entry.resolveCall(result);
    }
  }
  await connect();
  const { thread } = await rpc("thread/start", { model: models[0].id, cwd, sandbox: "read-only", approvalPolicy: "on-request",
    dynamicTools: [{ type: "function", name: "xz_probe", description: "Test tool", deferLoading: false,
      inputSchema: { type: "object", properties: { value: { type: "string" } }, required: ["value"], additionalProperties: false } }] });
  for (const entry of models) {
    protocol = entry.protocol;
    calls = executions = approvals = 0;
    finalText = "";
    const done = new Promise(resolveTurn => { complete = resolveTurn; });
    await rpc("turn/start", { model: entry.id, threadId: thread.id,
      input: [{ type: "text", text: sequence === 0 ? "first-turn" : "continue", text_elements: [] }] });
    const turn = await timeout(Promise.race([done, failure]));
    assert.equal(turn.status, "completed", turn.error?.message);
    turnIds.unshift(turn.id);
    assert.equal(executions, 1);
    assert.equal(calls, 3);
    assert.equal(approvals, 1, protocol + " file approval");
    assert.equal(finalText, "ok-call_" + sequence);
    console.log(protocol, "OK: same thread, tool result, approved file read, final text");
    sequence++;
  }
  core.stdin.end();
  await timeout(once(core, "exit"), 5000);
  await connect();
  const resumed = await rpc("thread/resume", { threadId: thread.id, excludeTurns: true,
    initialTurnsPage: { limit: 10, sortDirection: "desc", itemsView: "full" } });
  assert.equal(resumed.thread.id, thread.id);
  assert.deepEqual(resumed.initialTurnsPage.data.map(t => t.id), turnIds);
  for (const turn of resumed.initialTurnsPage.data) {
    const execution = turn.items.find(item => item.type === "commandExecution");
    assert.equal(execution?.exitCode, 0);
    assert.ok(execution.aggregatedOutput?.includes("Minimal upstream SSE conversations"), "actual file read missing");
  }
  console.log("Cold resume OK");
  if (process.env.XIZHOU_BRIDGE_METRICS === "1") {
    const sample = () => JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      `Get-Process -Id ${bridge.pid} | Select-Object WorkingSet64,CPU | ConvertTo-Json -Compress`],
      { windowsHide: true, encoding: "utf8", timeout: 5000 }));
    const active = sample();
    const idleAt = performance.now();
    await new Promise(resolveIdle => setTimeout(resolveIdle, 4000));
    const idle = sample();
    console.log("Bridge after four turns", active, "idle", idle, "CPU % of one core",
      ((idle.CPU - active.CPU) * 100000 / (performance.now() - idleAt)).toFixed(2));
  }
  bridge.stdin.end();
  const [status] = await timeout(once(bridge, "exit"), 3000);
  assert.equal(status, 0);
} finally {
  for (const child of [core, bridge]) {
    if (child && child.exitCode === null && !child.signalCode) {
      child.kill();
      await timeout(once(child, "exit"), 3000);
    }
  }
  mock.closeAllConnections();
  mock.close();
  if (dirname(cwd) === temp && /^xz-bridge-check-[a-zA-Z0-9]{6}$/.test(basename(cwd)) && await realpath(cwd) === cwd) {
    await rm(cwd, { recursive: true, maxRetries: 3 });
  }
}
