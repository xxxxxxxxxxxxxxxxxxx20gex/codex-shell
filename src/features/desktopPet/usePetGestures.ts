import { useCallback, useEffect, useLayoutEffect, useRef, type ButtonHTMLAttributes } from "react";
import type { WorkspacePhase } from "@xizhou/plugin-api";

export type Gesture = "click" | "repeatedClick" | "puzzled" | "stroke" | "hold" | "hover" | "drag";
const tapWindow = 320;

type Options = {
  automatic: boolean; hidden: boolean; canHover: boolean; relaxed: boolean; phase: WorkspacePhase;
  bindings?: { has(kind: Gesture): boolean };
  respond: (kind: Gesture) => boolean; leave: () => void; drag?: () => void;
};

export function usePetGestures({ automatic, bindings, hidden, canHover, relaxed, phase, respond, leave, drag }: Options): ButtonHTMLAttributes<HTMLButtonElement> {
  const listens = (kind: Gesture) => automatic || bindings?.has(kind);
  const hover = useRef<number | undefined>(undefined);
  const hold = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const clicks = useRef({ time: 0, count: 0 });
  const tap = useRef<number | undefined>(undefined);
  const stroke = useRef({ x: 0, direction: 0, turns: 0, time: 0, cooldown: 0 });
  const latest = useRef(respond);
  useLayoutEffect(() => { latest.current = respond; }, [respond]);

  const endPress = useCallback(() => {
    window.clearTimeout(hold.current);
    origin.current = null;
  }, []);
  const reset = useCallback(() => {
    window.clearTimeout(hover.current);
    endPress();
    stroke.current.turns = stroke.current.direction = 0;
  }, [endPress]);
  const cancelTap = useCallback(() => {
    window.clearTimeout(tap.current);
    clicks.current.count = 0;
  }, []);
  useLayoutEffect(() => {
    const cancel = () => {
      if (origin.current) suppressClick.current = true;
      reset();
      cancelTap();
    };
    window.addEventListener("blur", cancel);
    return () => { cancel(); window.removeEventListener("blur", cancel); };
  }, [phase, relaxed, hidden, reset, cancelTap]);
  useEffect(() => { if (!canHover) window.clearTimeout(hover.current); }, [canHover]);

  return {
    onPointerEnter(event) {
      stroke.current.x = event.clientX;
      if (!listens("hover") || !canHover || event.pointerType === "touch" || event.buttons) return;
      hover.current = window.setTimeout(() => latest.current("hover"), relaxed ? 650 : 300);
    },
    onPointerLeave() { reset(); if (!relaxed) leave(); },
    onPointerCancel: reset,
    onPointerUp: endPress,
    onPointerDown(event) {
      reset();
      window.clearTimeout(tap.current);
      suppressClick.current = false;
      if (event.button !== 0) return;
      origin.current = { x: event.screenX, y: event.screenY };
      if (listens("hold")) hold.current = window.setTimeout(() => {
        suppressClick.current = true;
        latest.current("hold");
      }, 600);
    },
    onPointerMove(event) {
      const from = origin.current;
      if (from && (event.buttons & 1)) {
        if (Math.hypot(event.screenX - from.x, event.screenY - from.y) < 5) return;
        endPress();
        if (drag) {
          cancelTap();
          suppressClick.current = true;
          drag();
          if (listens("drag")) respond("drag");
        }
        return;
      }
      if (!listens("stroke") || event.buttons || event.pointerType === "touch") return;
      // Count deliberate changes of direction, not the raw number of mouse events.
      const s = stroke.current;
      const now = Date.now();
      const dx = event.clientX - s.x;
      if (now < s.cooldown || Math.abs(dx) < Math.max(6, event.currentTarget.clientWidth * 0.12)) return;
      if (now - s.time > 500) s.turns = s.direction = 0;
      if (s.direction && s.direction !== Math.sign(dx)) s.turns++;
      s.direction = Math.sign(dx);
      s.x = event.clientX;
      s.time = now;
      if (s.turns >= 2 && respond("stroke")) {
        cancelTap();
        window.clearTimeout(hover.current);
        s.turns = 0;
        s.cooldown = now + 2500;
      }
    },
    onClick(event) {
      if (event.detail && suppressClick.current) return;
      reset();
      const now = Date.now();
      const group = relaxed || bindings?.has("repeatedClick") || bindings?.has("puzzled");
      const count = now - clicks.current.time < (group ? tapWindow : 500) ? clicks.current.count + 1 : 1;
      clicks.current = { time: now, count };
      const reply = () => {
        const kind = count >= 4 ? "puzzled" : "repeatedClick";
        if (count >= 2 && listens(kind) && latest.current(kind)) return;
        latest.current("click");
      };
      if (!group) return reply();
      // Interpret a burst once, before picking a character or starting an entrance.
      if (count > 4) return;
      window.clearTimeout(tap.current);
      if (count === 4) reply();
      else tap.current = window.setTimeout(reply, tapWindow);
    },
  };
}
