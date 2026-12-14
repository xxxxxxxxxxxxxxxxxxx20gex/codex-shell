import { ArrowUp } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";

export type ComposerSubmitAction = "queue" | "steer" | "steerUnavailable";

interface ComposerKeyModifiers {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export function composerSubmitAction(event: ComposerKeyModifiers, canSteer: boolean): ComposerSubmitAction | null {
  if (event.key !== "Enter") return null;
  if (event.shiftKey && (event.ctrlKey || event.metaKey)) return canSteer ? "steer" : "steerUnavailable";
  if (event.shiftKey) return null;
  return "queue";
}

interface SendModeControlProps {
  canSteer: boolean;
  hasDraft: boolean;
  running: boolean;
  onQueue: () => void;
  onSteer: () => void;
}

export function SendModeControl(props: SendModeControlProps) {
  if (!props.running || !props.hasDraft) {
    const label = props.running ? "排队发送" : "发送任务";
    return <button className="send-button" disabled={!props.hasDraft} onClick={props.onQueue} aria-label={label} title={label}><ArrowUp aria-hidden="true" /></button>;
  }
  return <RunningSendMenu {...props} />;
}

function RunningSendMenu({ onQueue, onSteer, canSteer }: SendModeControlProps) {
  const [entry, setEntry] = useState<"hover" | "first" | "last" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const anchor = useDismissiblePopover<HTMLDivElement>({
    open: entry !== null,
    returnFocus: false,
    onClose: () => {
      if (menu.current?.contains(document.activeElement)) trigger.current?.focus();
      setEntry(null);
    },
  });
  useLayoutEffect(() => {
    if (entry === "first" || entry === "last") {
      const items = menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (items?.length) items[entry === "first" ? 0 : items.length - 1].focus();
    }
  }, [entry]);

  function submit(action: () => void) {
    setEntry(null);
    action();
  }

  return (
    <div className="send-mode-anchor" ref={anchor}
      onMouseEnter={() => setEntry(current => current ?? "hover")}
      onMouseLeave={() => { if (!menu.current?.contains(document.activeElement)) setEntry(null); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setEntry(null); }}>
      <button ref={trigger} className="send-button" aria-label="排队发送" title="排队发送" aria-haspopup="menu" aria-expanded={entry !== null}
        onClick={() => submit(onQueue)} onKeyDown={event => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setEntry(event.key === "ArrowDown" ? "first" : "last");
        }}><ArrowUp aria-hidden="true" /></button>
      {entry && (
        <div className="send-mode-menu-bridge">
          <div ref={menu} className="send-mode-menu" role="menu" aria-label="发送方式" onKeyDown={event => moveMenuFocus(event, event.currentTarget)}>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => submit(onQueue)}>
              <span className="send-mode-label"><strong>排队发送</strong><kbd>Enter</kbd></span>
              <small>等待当前任务完成后发送</small>
            </button>
            <button type="button" role="menuitem" tabIndex={-1} disabled={!canSteer} onClick={() => submit(onSteer)}>
              <span className="send-mode-label"><strong>立即引导</strong><kbd>Ctrl + Shift + Enter</kbd></span>
              <small>{canSteer ? "补充当前任务的要求" : "当前阶段不可引导"}</small>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
