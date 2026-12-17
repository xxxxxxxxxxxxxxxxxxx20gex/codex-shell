import { useLayoutEffect, useRef } from "react";
import { cell, spriteLabels, type Sprite } from "./sprite";
import { frameOffset } from "./spriteTiming";
import { playbackClock, type Position } from "./spritePlayback";

type Props = {
  sprite: Sprite;
  row: number;
  start?: number;
  paused?: boolean;
  thumbnail?: boolean;
  onReady?: (duration: number) => void;
  onFrame?: (frame: number) => void;
};

export function SpriteFrame({ sprite, row, start, paused, thumbnail, onReady, onFrame }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ sprite: Sprite; position: Position; looping: boolean } | null>(null);
  const ready = useRef(onReady);
  const size = thumbnail ? 112 : cell;
  const track = sprite.tracks[row];
  useLayoutEffect(() => { ready.current = onReady; }, [onReady]);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const previous = last.current?.sprite === sprite ? last.current.position : undefined;
    last.current = null;
    const draw = (r: number, frame: number) => {
      const index = frameOffset(sprite.tracks, r) + frame;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(sprite.canvas, (index % sprite.columns)*cell, Math.floor(index / sprite.columns)*cell, cell, cell, 0, 0, size, size);
      if (r === row) onFrame?.(frame);
    };
    if (paused || thumbnail) return draw(row, start ?? 0);
    const clock = playbackClock(sprite.tracks, previous, row, start);
    const origin = performance.now();
    let timer: number;
    const tick = () => {
      const { row: r, frame, remaining, looping } = clock(performance.now() - origin);
      draw(r, frame);
      if (looping && last.current?.looping === false) ready.current?.(track.duration);
      last.current = { sprite, position: { row: r, frame }, looping };
      timer = window.setTimeout(tick, Math.ceil(remaining));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [sprite, row, track, size, start, paused, thumbnail, onFrame]);
  useLayoutEffect(() => {
    if (last.current?.looping) onReady?.(track.duration);
  }, [onReady, track, sprite, row]);
  return <canvas ref={ref} width={size} height={size} role="img" aria-hidden={thumbnail} aria-label={spriteLabels[row]} />;
}
