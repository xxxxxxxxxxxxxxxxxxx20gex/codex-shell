import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles, Square, X } from "lucide-react";
import type { PluginAgent } from "@xizhou/plugin-api";
import { CompactIconButton } from "../../../shared/CompactIconButton";
import { errorMessage } from "../../../shared/errors";
import { designTools } from "./designTools";
import type { Motion } from "./library";
import type { Flow, Plan } from "./graph";

type Props = {
  ask: PluginAgent; plan: Plan; index: number; items: Map<string, Motion>; selected?: string;
  blocked: boolean; close: () => void; apply: (next: Flow, preview: boolean) => void;
};

export function DesignChat({ ask, plan, index, items, selected, blocked, close, apply }: Props) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<{ flow: Flow; message: string }>();
  const [error, fail] = useState("");
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const flow = plan.flows[index];
  function cancel() {
    active.current?.abort(); active.current = null;
    setPending(false);
    input.current?.focus();
  }
  useLayoutEffect(() => {
    if (active.current) {
      cancel();
      fail("画布已更改，已停止本次编排。可重新发送。");
    }
    return () => active.current?.abort();
  }, [plan, index, items, blocked]);

  async function send() {
    if (!text.trim() || active.current || blocked) return;
    const request = new AbortController();
    active.current = request;
    setPending(true); setReply(undefined); fail("");
    try {
      const { tools, instructions, result } = designTools(flow, items, selected);
      const answer = await ask({ tools, instructions, prompt: text.trim(), signal: request.signal });
      if (request.signal.aborted) return;
      const next = result();
      if (next.flow === flow && !next.preview) {
        fail(`画布未修改。${answer.slice(0, 240) || "请提供具体的动作和触发方式。"}`);
        return;
      }
      active.current = null;
      apply(next.flow, next.preview);
      setReply({ flow: next.flow, message: next.flow === flow ? "已开始试播" : `已更新「${next.flow.name}」· ${next.flow.steps.length} 个节点，可撤销` });
      setText("");
    } catch (e) {
      if (!request.signal.aborted) fail(errorMessage(e).slice(0, 240));
    } finally {
      if (!request.signal.aborted) cancel();
    }
  }
  return <form className="pw-design" onSubmit={e => { e.preventDefault(); void send(); }} onKeyDown={e => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); if (pending) cancel(); else close(); }
  }}>
    <Sparkles aria-hidden="true" />
    <input ref={input} autoFocus aria-label="AI 编排要求" maxLength={2000} value={text} readOnly={pending}
      placeholder={selected ? "描述如何修改选中的节点…" : "例如：在两个动作之间随机等待 2 到 4 秒"}
      onChange={e => { setText(e.target.value); fail(""); setReply(undefined); }} />
    {pending ? <CompactIconButton key="stop" label="停止编排" icon={<Square />} onClick={e => { e.preventDefault(); cancel(); }} /> :
      <CompactIconButton label="发送编排要求" type="submit" icon={<ArrowUp />} disabled={!text.trim()} className="pet-apply" />}
    <CompactIconButton label="关闭 AI 编排" icon={<X />} onClick={close} />
    <p role={error ? "alert" : "status"}>{pending ? "正在编排…" : error || (reply?.flow === flow && reply.message) || "只编辑当前工作流，保存和启用由你决定。"}</p>
  </form>;
}
