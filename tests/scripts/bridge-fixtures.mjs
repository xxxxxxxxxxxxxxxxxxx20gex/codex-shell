// Minimal upstream SSE conversations; never forward probe content outside loopback.
export function fixture(protocol, id, call, name = "xz_probe", args = { value: id }) {
  const text = "ok-" + id;
  const data = value => "data: " + JSON.stringify(value) + "\n\n";
  const event = (type, body) => "event: " + type + "\n" + data({ type, ...body });
  switch (protocol) {
    case "chat": {
      const chunk = (delta, finish_reason = null) => data({
        id: "chatcmpl-" + id, object: "chat.completion.chunk", model: "mock-chat",
        choices: [{ index: 0, delta, finish_reason }],
      });
      return chunk({ role: "assistant" }) + chunk(call ? { tool_calls: [{
        index: 0, type: "function", id, function: { name, arguments: JSON.stringify(args) },
      }] } : { content: text }) + chunk({}, call ? "tool_calls" : "stop") + "data: [DONE]\n\n";
    }
    case "claude":
      return event("message_start", { message: {
        id: "msg_" + id, type: "message", role: "assistant", model: "mock-claude", content: [], usage: { input_tokens: 10, output_tokens: 1 },
      } }) + event("content_block_start", { index: 0, content_block: call
        ? { type: "tool_use", name, id, input: {} } : { type: "text", text: "" } })
        + event("content_block_delta", { index: 0, delta: call
          ? { type: "input_json_delta", partial_json: JSON.stringify(args) } : { type: "text_delta", text } })
        + event("content_block_stop", { index: 0 })
        + event("message_delta", { delta: { stop_reason: call ? "tool_use" : "end_turn" }, usage: { output_tokens: 10 } })
        + event("message_stop", {});
    case "gemini":
      return data({ responseId: "g-" + id, modelVersion: "mock-gemini", candidates: [{ index: 0,
        content: { role: "model", parts: [call ? { functionCall: { id, name, args } } : { text }] }, finishReason: "STOP",
      }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 } });
    case "responses": {
      const item = call
        ? { type: "function_call", id: "fc_" + id, call_id: id, name, arguments: JSON.stringify(args), status: "completed" }
        : { type: "message", id: "msg_" + id, role: "assistant", content: [{ type: "output_text", text }], status: "completed" };
      const response = { id: "resp_" + id + (call ? "_call" : "_text"), object: "response" };
      return event("response.created", { response: { ...response, status: "in_progress" } })
        + event("response.output_item.added", { output_index: 0, item: call ? { ...item, arguments: "" } : { ...item, content: [] } })
        + event("response.output_item.done", { output_index: 0, item })
        + event("response.completed", { response: { ...response, status: "completed", output: [item] } });
    }
    default: throw new Error("Unexpected route");
  }
}
