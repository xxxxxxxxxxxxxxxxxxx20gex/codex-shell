import { useEffect, useLayoutEffect, useRef } from "react";
import { cell, rows, type Sprite } from "./sprite";
import { frameClock, frameOffset } from "./spriteTiming";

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
  const { label } = rows[row];
  const track = sprite.tracks[row];
  const { duration } = track;
  useEffect(() => { onReady?.(duration); }, [duration, onReady]);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const offset = frameOffset(sprite.tracks, row);
    const draw = (frame: number) => {
      const index = offset + frame;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(sprite.canvas, (index % sprite.columns)*cell, Math.floor(index / sprite.columns)*cell, cell, cell, 0, 0, size, size);
      onFrame?.(frame);
    };
    if (paused || thumbnail) return draw(start);
    const clock = frameClock(track, start);
    const origin = performance.now();
    let timer: number;
    const tick = () => {
      const { frame, remaining } = clock(performance.now() - origin);
      draw(frame);
      timer = window.setTimeout(tick, Math.ceil(remaining));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [sprite, row, track, size, start, paused, thumbnail, onFrame]);
  return <canvas ref={ref} width={size} height={size} role="img" aria-hidden={thumbnail} aria-label={label} />;
}
