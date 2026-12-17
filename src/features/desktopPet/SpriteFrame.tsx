import { useLayoutEffect, useRef } from "react";
import { cell, columns, spriteLabels, type Sprite } from "./sprite";
import { role } from "./companion";
import { useActionSheet } from "./useActionSheet";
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
  onUnavailable?: () => void;
};

export function SpriteFrame({ sprite, row: requested, start, paused, thumbnail, onReady, onFrame, onUnavailable }: Props) {
  const { sheet, index, pose, failed } = useActionSheet(requested);
  const row = failed ? role.idle : requested;
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ sprite: Sprite; position: Position; looping: boolean } | null>(null);
  const ready = useRef(onReady);
  const size = thumbnail ? 112 : cell;
  const track = sprite.tracks[row] ?? sheet?.tracks[index];
  useLayoutEffect(() => { if (failed) onUnavailable?.(); }, [failed, onUnavailable]);
  useLayoutEffect(() => { ready.current = onReady; }, [onReady]);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !track) return;
    const previous = last.current?.sprite === sprite ? last.current.position : undefined;
    last.current = null;
    const draw = (r: number, frame: number) => {
      ctx.clearRect(0, 0, size, size);
      if (sheet && pose && r === requested) {
        const at = frameOffset(sheet.tracks, index) + frame;
        ctx.drawImage(sheet.canvas, at % columns * cell + 8, Math.floor(at / columns) * cell + 8, 240, 240,
          128 - pose.x * pose.scale, 209 - pose.y * pose.scale, 240 * pose.scale, 240 * pose.scale);
      } else {
        const at = frameOffset(sprite.tracks, r) + frame;
        ctx.drawImage(sprite.canvas, (at % sprite.columns)*cell, Math.floor(at / sprite.columns)*cell, cell, cell, 0, 0, size, size);
      }
      if (r === row) onFrame?.(frame);
    };
    if (paused || thumbnail) return draw(row, start ?? 0);
    const clock = playbackClock(sprite.tracks, previous, row, start, track);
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
  }, [sprite, row, track, size, start, paused, thumbnail, onFrame, sheet, index, pose, requested]);
  useLayoutEffect(() => {
    if (track && last.current?.looping) onReady?.(track.duration);
  }, [onReady, track, sprite, row]);
  return <canvas ref={ref} width={size} height={size} role="img" aria-hidden={thumbnail} aria-busy={!track}
    aria-label={spriteLabels[row] ?? pose?.label} aria-description={failed ? "联动素材读取失败，已恢复待机" : undefined} />;
}
