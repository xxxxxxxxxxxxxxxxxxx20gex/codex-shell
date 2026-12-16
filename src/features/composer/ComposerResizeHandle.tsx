import { useRef, useState, type DOMAttributes, type RefObject } from "react";
import { GripHorizontal } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";

interface Props {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  variant?: "grip" | "edge";
}

export function ComposerResizeHandle({ inputRef, variant = "grip" }: Props) {
  const drag = useRef<{ id: number; y: number; height: number; restoreFocus: boolean } | null>(null);
  const [percent, setPercent] = useState(0);

  function resize(height: number) {
    const input = inputRef.current;
    if (!input) return;
    const style = getComputedStyle(input);
    const min = parseFloat(style.minHeight);
    const max = parseFloat(style.maxHeight);
    const next = Math.max(min, Math.min(max, height));
    input.style.height = `${next}px`;
    if (variant === "edge") setPercent(Math.round(100 * (next - min) / (max - min)));
    else input.dataset.manualHeight = "true";
  }

  function finish(target: HTMLElement) {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    if (target.hasPointerCapture(active.id)) target.releasePointerCapture(active.id);
    if (active.restoreFocus && document.activeElement === target) inputRef.current?.focus({ preventScroll: true });
  }

  const handlers = {
    onPointerDown(event) {
      const input = inputRef.current;
      if (event.button !== 0 || drag.current || !input) return;
      event.preventDefault();
      drag.current = {
        id: event.pointerId, y: event.clientY, height: input.getBoundingClientRect().height,
        restoreFocus: variant === "edge" && document.activeElement === input,
      };
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event) {
      const active = drag.current;
      if (active?.id === event.pointerId) resize(active.height + active.y - event.clientY);
    },
    onLostPointerCapture(event) {
      if (drag.current?.id === event.pointerId) finish(event.currentTarget);
    },
    onKeyDown(event) {
      if (event.key === "Escape" && drag.current) {
        resize(drag.current.height);
        finish(event.currentTarget);
        event.preventDefault();
        event.stopPropagation();
      }
      if ((event.key === "ArrowUp" || event.key === "ArrowDown") && inputRef.current) {
        event.preventDefault();
        resize(inputRef.current.getBoundingClientRect().height + (event.key === "ArrowUp" ? 16 : -16));
      }
    },
  } satisfies DOMAttributes<HTMLElement>;

  if (variant === "edge") {
    return <div {...handlers} className="composer-resize-edge" role="separator" tabIndex={0}
      aria-label="调整输入框高度" aria-orientation="horizontal" aria-valuenow={percent} />;
  }
  return <CompactIconButton {...handlers}
    className="composer-resize-handle"
    label="调整输入框高度"
    title="向上拖动增高，向下拖动缩小；也可使用上下方向键"
    icon={<GripHorizontal aria-hidden="true" />}
  />;
}
