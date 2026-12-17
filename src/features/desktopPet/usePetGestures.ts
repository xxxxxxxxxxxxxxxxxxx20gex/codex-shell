import { useCallback, useEffect, useLayoutEffect, useRef, type ButtonHTMLAttributes } from "react";

export type Gesture = "click" | "repeatedClick" | "puzzled" | "stroke" | "hold" | "hover" | "drag";

export function usePetGestures(automatic: boolean, hidden: boolean, canHover: boolean,
  respond: (kind: Gesture) => boolean, leave: () => void, drag?: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
  const hover = useRef<number | undefined>(undefined);
  const hold = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const clicks = useRef({ time: 0, count: 0 });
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
  useEffect(() => {
    if (hidden) reset();
    window.addEventListener("blur", reset);
    return () => { reset(); window.removeEventListener("blur", reset); };
  }, [hidden, reset]);
  useEffect(() => { if (!canHover) window.clearTimeout(hover.current); }, [canHover]);

  return {
    onPointerEnter(event) {
      stroke.current.x = event.clientX;
      if (!automatic || !canHover || event.pointerType === "touch" || event.buttons) return;
      hover.current = window.setTimeout(() => latest.current("hover"), 300);
    },
    onPointerLeave() { reset(); leave(); },
    onPointerCancel: reset,
    onPointerUp: endPress,
    onPointerDown(event) {
      reset();
      suppressClick.current = false;
      if (event.button !== 0) return;
      origin.current = { x: event.screenX, y: event.screenY };
      if (automatic) hold.current = window.setTimeout(() => {
        suppressClick.current = latest.current("hold");
      }, 600);
    },
    onPointerMove(event) {
      const from = origin.current;
      if (from && (event.buttons & 1)) {
        if (Math.hypot(event.screenX - from.x, event.screenY - from.y) < 5) return;
        endPress();
        if (drag) {
          suppressClick.current = true;
          drag();
          if (automatic) respond("drag");
        }
        return;
      }
      if (!automatic || event.buttons || event.pointerType === "touch") return;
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
        window.clearTimeout(hover.current);
        s.turns = 0;
        s.cooldown = now + 2500;
      }
    },
    onClick(event) {
      if (event.detail && suppressClick.current) return;
      reset();
      const now = Date.now();
      const count = now - clicks.current.time < 500 ? clicks.current.count + 1 : 1;
      clicks.current = { time: now, count };
      if (automatic && count >= 2 && respond(count >= 4 ? "puzzled" : "repeatedClick")) return;
      respond("click");
    },
  };
}
