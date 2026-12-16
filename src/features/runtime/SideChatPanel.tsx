import { ArrowUp, ChevronDown, ChevronLeft, Link2, Maximize2, Minimize2, Square, X } from "lucide-react";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Model } from "../../generated/app-server/v2/Model";
import { ComposerResizeHandle } from "../composer/ComposerResizeHandle";
import { ModelQuickPicker } from "../models/ModelQuickPicker";
import { modelIdDisplayName } from "../models/modelPresentation";
import { ConversationTimeline } from "../threads/ConversationTimeline";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { SideChat } from "./useSideChat";
import "./SideChatPanel.css";

interface Props {
  chat: SideChat;
  loadModels: () => Promise<Model[]>;
  maximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  onBack?: () => void;
}

export function SideChatPanel({ chat, loadModels, maximized, onToggleMaximize, onClose, onBack }: Props) {
  const draft = chat.draft;
  const [pickerOpen, setPickerOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { modelId, reasoningEffort } = chat.modelSettings;
  const model = modelIdDisplayName(modelId) || "选择模型";
  const modelTitle = [chat.followsMain ? "跟随主对话" : "仅当前侧聊", model, reasoningEffort, chat.running && "下轮生效"].filter(Boolean).join(" · ");

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!chat.thread || !draft.trim() || chat.running || chat.submitting) return;
    await chat.sendDraft();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <section className="side-chat-panel" aria-label="侧边聊天">
      <header className="side-chat-header">
        <div className="side-chat-title-group">
          {onBack && <CompactIconButton className="side-chat-back" onClick={onBack} label="返回功能区" icon={<ChevronLeft aria-hidden="true" />} />}
          <strong>侧边聊天</strong>
        </div>
        <div className="side-chat-actions">
          <CompactIconButton onClick={onToggleMaximize} label={maximized ? "恢复侧边栏宽度" : "最大化侧边栏"} icon={maximized ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />} />
          <CompactIconButton onClick={onClose} label="关闭侧边聊天" title="关闭并清空侧聊" icon={<X aria-hidden="true" />} />
        </div>
      </header>
      {chat.error && <div className="side-chat-error" role="alert">{chat.error}</div>}
      <div className="side-chat-body">
        {chat.turns.length > 0 ? (
          <ConversationTimeline
            turns={chat.turns}
            running={chat.running}
            retryingMessage={chat.retryingMessage}
            threadId={chat.thread?.id}
            onAnswerQuestions={chat.answerQuestions}
            forkDisabled
            plansByTurnId={chat.plansByTurnId}
            activeItemTurnIds={chat.activeItemTurnIds}
            mcpProgressByItemId={chat.mcpProgressByItemId}
            processEventsByTurnId={chat.processEventsByTurnId}
          />
        ) : (
          <div className="side-chat-empty">
            <strong>{chat.inheritedContext ? "已继承主对话上下文" : "独立侧聊"}</strong>
            <span>只读访问，关闭后清空。返回可保留对话。</span>
          </div>
        )}
      </div>
      <form className="side-chat-composer" onSubmit={submit}>
        <ComposerResizeHandle inputRef={inputRef} variant="edge" />
        <textarea ref={inputRef} autoFocus aria-label="侧聊消息" value={draft} onChange={(event) => chat.setDraft(event.target.value)} onKeyDown={handleKeyDown}
          placeholder={!chat.thread ? "正在准备侧聊…" : chat.running ? "可先起草，回复后再发送…" : "输入侧聊消息…"}
          disabled={!chat.thread} readOnly={chat.submitting} rows={2} />
        <div className="side-chat-composer-footer">
          <div className="model-picker-anchor" onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPickerOpen(false);
          }}>
            <button type="button" className="model-button" ref={trigger} disabled={!chat.thread}
              title={modelTitle} aria-label={`侧聊模型：${modelTitle}`} aria-haspopup="dialog" aria-expanded={pickerOpen}
              onClick={() => setPickerOpen(open => !open)}>
              {chat.followsMain && <Link2 aria-hidden="true" size={14} />}
              <span>{model}</span>{reasoningEffort && <small>{reasoningEffort}</small>}
              <ChevronDown className="chevron-icon" aria-hidden="true" />
            </button>
            {pickerOpen && <ModelQuickPicker settings={chat.modelSettings} loadModels={loadModels}
              onChange={chat.setModelOverride} onClose={() => setPickerOpen(false)}
              followMain={{ active: chat.followsMain, select: () => {
                chat.setModelOverride(null);
                setPickerOpen(false);
                trigger.current?.focus();
              } }} />}
          </div>
          {chat.running ? (
            <button type="button" className="stop-button" onClick={() => void chat.interrupt()} title="停止侧边聊天" aria-label="停止侧边聊天"><Square aria-hidden="true" /></button>
          ) : (
            <button type="submit" className="send-button" disabled={!chat.thread || !draft.trim() || chat.submitting} title="Enter 发送 · Shift+Enter 换行" aria-label="发送"><ArrowUp aria-hidden="true" /></button>
          )}
        </div>
      </form>
    </section>
  );
}
