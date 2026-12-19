import { expect, it, vi } from "vitest";
import { AppServerClient } from "./appServerClient";
import { FakeTransport } from "./appServerClientTestSupport";
import { hasPluginTask, ownsPluginThread, runPluginAgent } from "./pluginAgent";

const settings = { modelId: "test-model", reasoningEffort: "high", reasoningSummary: null, verbosity: null, serviceTier: "default" } as const;
const threadId = "private", turnId = "run";
async function setup() {
  const transport = new FakeTransport();
  const client = new AppServerClient(transport);
  await client.start();
  const controller = new AbortController();
  const call = vi.fn(() => "ok");
  const tools = [{ name: "notes_edit", description: "edit", inputSchema: { type: "object" }, call }];
  const run = () => runPluginAgent(client, settings, { prompt: "test", instructions: "notes", tools, signal: controller.signal });
  const result = run();
  expect(hasPluginTask(client)).toBe(true);
  const last = () => transport.sent[transport.sent.length - 1];
  const request = last();
  expect(request.params).toMatchObject({ model: settings.modelId, ephemeral: true, permissions: ":read-only", approvalPolicy: "never", environments: [],
    dynamicTools: [{ type: "function", name: "notes_edit", inputSchema: { type: "object" }, deferLoading: false }] });
  transport.emit({ id: request.id, result: { thread:{ id:threadId, ephemeral:true }, approvalPolicy:"never", sandbox:{type:"readOnly",networkAccess:false} } });
  await vi.waitFor(() => expect(last().method).toBe("turn/start"));
  expect(last().params).toMatchObject({ model: settings.modelId, effort: settings.reasoningEffort, serviceTier: settings.serviceTier });
  expect(ownsPluginThread(client,threadId)).toBe(true);
  expect(ownsPluginThread(client,"main")).toBe(false);
  transport.emit({ id: last().id, result: { turn:{id:turnId} } });
  transport.emit({ method: "turn/started", params: { threadId, turn:{id:turnId} } });
  const invoke = (id: number, overrides = {}) => transport.emit({ method:"item/tool/call", id,
    params:{ threadId, turnId, namespace:null, tool:"notes_edit", arguments:{ test:true }, ...overrides } });
  async function ack(method: string) {
    await vi.waitFor(() => expect(last().method).toBe(method));
    transport.emit({id:last().id,result:{}});
  }
  return { result, invoke, transport, call, controller, run, ack, last, client };
}

it("routes only matching tool calls and releases the one-turn registration", async () => {
  const { result, invoke, transport, call, run, ack, last, client } = await setup();
  await expect(run()).rejects.toThrow("正在运行");
  invoke(41, {threadId:"main"}); invoke(42, {turnId:"other"}); invoke(43, {namespace:"other"}); invoke(44);
  await vi.waitFor(() => expect(last().result).toEqual({ success:true, contentItems:[{type:"inputText",text:"ok"}] }));
  expect(call).toHaveBeenCalledExactlyOnceWith({test:true});
  transport.emit({ method:"item/completed", params:{threadId,turnId,item:{type:"agentMessage",text:"done"}} });
  transport.emit({ method:"turn/completed", params:{threadId,turn:{id:turnId,status:"completed"}} });
  await ack("thread/unsubscribe");
  await expect(result).resolves.toBe("done");
  invoke(45);
  expect(call).toHaveBeenCalledTimes(1);
  expect(last().error).toBeDefined();
  expect(hasPluginTask(client)).toBe(false);
  expect(ownsPluginThread(client,threadId)).toBe(false);
});

it("interrupts a cancelled request and does not process late writes", async () => {
  const { result, invoke, controller, call, ack } = await setup();
  const rejected = expect(result).rejects.toMatchObject({name:"AbortError"});
  controller.abort(); invoke(41);
  await ack("turn/interrupt"); await ack("thread/unsubscribe");
  await rejected;
  expect(call).not.toHaveBeenCalled();
});

it("clears ownership and rejects pending work on Core shutdown", async () => {
  const { result, transport, client } = await setup();
  transport.emitStopped();
  await expect(result).rejects.toThrow("已断开");
  expect(ownsPluginThread(client,threadId)).toBe(false);
});
