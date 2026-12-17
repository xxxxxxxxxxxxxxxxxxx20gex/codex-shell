import { useEffect, useLayoutEffect, useRef } from "react";
import { cell, rows, type Sprite } from "./sprite";

type Props = {
  sprite: Sprite;
  row: number;
  start?: number;
  paused?: boolean;
  thumbnail?: boolean;
  onReady?: (duration: number) => void;
  onFrame?: (frame: number) => void;
};

export function SpriteFrame({ sprite, row, start = 0, paused, thumbnail, onReady, onFrame }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = thumbnail ? 112 : cell;
  const { label, duration } = rows[row];
  useEffect(() => { onReady?.(duration); }, [duration, onReady]);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let frame = start;
    const draw = () => {
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(sprite.canvas, frame*cell, row*cell, cell, cell, 0, 0, size, size);
      onFrame?.(frame);
      frame = (frame + 1) % sprite.columns;
    };
    draw();
    if (paused || thumbnail) return;
    const timer = window.setInterval(draw, duration / sprite.columns);
    return () => window.clearInterval(timer);
  }, [sprite, row, duration, size, start, paused, thumbnail, onFrame]);
  return <canvas ref={ref} width={size} height={size} role="img" aria-hidden={thumbnail} aria-label={label} />;
}
