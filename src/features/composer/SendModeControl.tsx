import { ArrowUp, ClockArrowUp, CornerDownRight, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./SendModeControl.css";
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
  executing: boolean;
  onInterrupt?: () => void;
  onQueue: () => void;
  onSteer: () => void;
}

export function SendModeControl(props: SendModeControlProps) {
  if (!props.running) {
    return <button type="button" className="send-button" disabled={!props.hasDraft} onClick={props.onQueue} aria-label="发送任务" title="发送任务"><ArrowUp aria-hidden="true" /></button>;
  }
  return (
    <div className="task-controls">
      {props.hasDraft && <RunningSendMenu {...props} />}
      <button type="button" className="stop-button" disabled={!props.onInterrupt} onClick={props.onInterrupt}
        aria-label="停止任务" title={props.onInterrupt ? "停止任务" : "当前阶段无法停止"}>
        {props.executing && <svg className="task-orbit" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" rx="11" pathLength="100" />
        </svg>}
        <Square aria-hidden="true" />
      </button>
    </div>
  );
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
  // Crossing the draft to reach the menu must not intercept text selection.
  useEffect(() => {
    if (entry !== "hover") return;
    const composer = anchor.current?.closest(".composer");
    function leave() {
      if (!menu.current?.contains(document.activeElement)) setEntry(null);
    }
    function checkControl(event: Event) {
      const target = event.target;
      if (target instanceof Element && target.closest("button") && !anchor.current?.contains(target)) leave();
    }
    composer?.addEventListener("mouseleave", leave);
    composer?.addEventListener("mouseover", checkControl);
    return () => {
      composer?.removeEventListener("mouseleave", leave);
      composer?.removeEventListener("mouseover", checkControl);
    };
  }, [anchor, entry]);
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
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setEntry(null); }}>
      <button type="button" ref={trigger} className="send-button" aria-label="排队发送" aria-haspopup="menu" aria-expanded={entry !== null}
        onClick={() => submit(onQueue)} onKeyDown={event => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setEntry(event.key === "ArrowDown" ? "first" : "last");
        }}><ClockArrowUp aria-hidden="true" /></button>
      {entry && (
        <div className="send-mode-menu-bridge">
          <div ref={menu} className="send-mode-menu" role="menu" aria-label="发送方式" onKeyDown={event => moveMenuFocus(event, event.currentTarget)}>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => submit(onQueue)}>
              <ClockArrowUp aria-hidden="true" />排队发送<kbd>Enter</kbd>
            </button>
            <button type="button" role="menuitem" tabIndex={-1} disabled={!canSteer} onClick={() => submit(onSteer)}>
              <CornerDownRight aria-hidden="true" />立即引导<kbd>Ctrl + Shift + Enter</kbd>
              {!canSteer && <small>当前阶段不可引导</small>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
