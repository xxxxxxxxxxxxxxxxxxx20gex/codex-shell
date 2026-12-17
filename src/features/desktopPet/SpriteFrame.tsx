import { useEffect, useLayoutEffect, useRef } from "react";
import { columns, rows, type Sprite } from "./sprite";

export function SpriteFrame({ sprite, row, onReady }: { sprite: Sprite; row: number; onReady?: (duration: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = sprite.canvas.width / columns;
  const { label, ms } = rows[row];
  useEffect(() => { onReady?.(ms * columns); }, [ms, onReady]);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let frame = 0;
    const draw = () => {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(sprite.canvas, frame*size, row*size, size, size, 0, 0, size, size);
      frame = (frame + 1) % columns;
    };
    draw();
    const timer = window.setInterval(draw, ms);
    return () => window.clearInterval(timer);
  }, [sprite, row, ms, size]);
  return <canvas ref={ref} width={size} height={size} role="img" aria-label={label} />;
}
