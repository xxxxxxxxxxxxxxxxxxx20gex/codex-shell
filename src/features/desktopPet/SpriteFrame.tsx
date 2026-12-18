import { useLayoutEffect, useMemo, useRef } from "react";
import { cell, columns, spriteLabels, type Sprite } from "./sprite";
import { role } from "./companion";
import { frameLeft, pageFor, pages } from "./dogAtlas";
import { useActionSheet } from "./useActionSheet";
import { frameOffset } from "./spriteTiming";
import { buffered, performanceTrack, playbackClock, switchPause, type Pace, type Position, type ScheduleEnd } from "./spritePlayback";

type Props = {
  sprite: Pick<Sprite, "canvas" | "columns" | "tracks">;
  speed?: number;
  label?: string;
  cut?: boolean;
  row: number;
  start?: number;
  paused?: boolean;
  thumbnail?: boolean;
  pace?: Pace;
  onReady?: (duration: number, schedule?: ScheduleEnd) => void;
  onFrame?: (frame: number) => void;
  onUnavailable?: () => void;
};

export function SpriteFrame({ sprite, row: requested, start, paused, thumbnail, pace, onReady, onFrame, onUnavailable, speed, label, cut }: Props) {
  const { sheet, index, pose, meeting, failed } = useActionSheet(requested);
  const row = failed ? role.idle : requested;
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ sprite: Props["sprite"]; position: Position; looping: boolean } | null>(null);
  const ready = useRef(onReady);
  const size = thumbnail ? 112 : cell;
  const sourceTrack = sprite.tracks[row] ?? sheet?.tracks[index];
  const begin = pace ? onReady : undefined;
  const track = useMemo(() => {
    if (sourceTrack && speed) return { ...sourceTrack, duration: Math.round(sourceTrack.duration * 100 / speed) };
    return pace && sourceTrack ? performanceTrack(sourceTrack, row, pace) : sourceTrack;
  }, [pace, sourceTrack, row, speed]);
  useLayoutEffect(() => { if (failed) onUnavailable?.(); }, [failed, onUnavailable]);
  useLayoutEffect(() => { ready.current = onReady; }, [onReady]);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !track) return;
    const previous = !cut && last.current?.sprite === sprite ? last.current.position : undefined;
    last.current = null;
    const draw = (r: number, frame: number) => {
      const page = pageFor(r);
      if (page) {
        const source = page === pages.meeting ? meeting : sheet;
        if (!source) return;
        const slot = page.findIndex(item => item.row === r);
        const anchor = page[slot];
        const at = frameOffset(source.tracks, slot) + Math.min(frame, source.tracks[slot].delays.length - 1);
        const scale = anchor.scale;
        ctx.drawImage(source.canvas, at % columns * cell + 8, Math.floor(at / columns) * cell + 8, 240, 240,
          frameLeft(anchor), 209 - anchor.y * scale, 240 * scale, 240 * scale);
      } else {
        const at = frameOffset(sprite.tracks, r) + frame;
        ctx.drawImage(sprite.canvas, (at % sprite.columns)*cell, Math.floor(at / sprite.columns)*cell, cell, cell, 0, 0, size, size);
      }
      if (r === row) onFrame?.(frame);
    };
    if (paused || thumbnail) {
      ctx.clearRect(0, 0, size, size);
      return draw(row, start ?? 0);
    }
    const clock = playbackClock(sprite.tracks, previous, row, cut ? track.enter ?? 0 : start, track, { settle: !speed && !failed && pose?.settle, pace });
    const pause = buffered(pace) && previous && previous.row !== row ? switchPause : 0;
    let origin = performance.now() + pause;
    let boundary = 0;
    let end: { at: number; finish: () => void } | undefined;
    let timer: number;
    let lastRow = previous?.row;
    let landing = -Infinity;
    const tick = () => {
      const now = performance.now();
      // Absorb timer jitter, but never seek past the next drawing after a
      // stall. Finite actions finish on this same clock, before wrapping.
      if (pace && now - origin > boundary + 12) origin = now - boundary;
      const elapsed = Math.max(0, now - origin);
      if (end && elapsed >= end.at) {
        end.finish();
        return;
      }
      const { row: r, frame, remaining, looping, resting, mirror } = clock(elapsed);
      // Keep the ink opaque. A small landing at the shared floor avoids a
      // double outline when two different drawings meet.
      if (lastRow !== undefined && r !== lastRow && (pageFor(lastRow) || pageFor(r))) landing = now;
      lastRow = r;
      const settle = Math.min(1, (now - landing) / 140);
      const height = resting === undefined ? 1 - .07 * (1 - settle) ** 3 : 1 + .013 * (1 - Math.cos(resting * Math.PI / 1450));
      ctx.clearRect(0, 0, size, size);
      ctx.setTransform(mirror ? -1 : 1, 0, 0, height, mirror ? size : 0, 209 * (1 - height));
      draw(r, frame);
      ctx.resetTransform();
      if (!failed && looping && !last.current?.looping) {
        if (begin) begin(track.duration, (after, finish) => { end = { at: boundary + after, finish }; });
        else if (!pace && last.current) ready.current?.(track.duration);
      }
      last.current = { sprite, position: { row: r, frame, mirror }, looping };
      boundary = Math.ceil(elapsed + remaining);
      const delay = Math.min(remaining, end ? end.at - elapsed : Infinity);
      timer = window.setTimeout(tick, Math.ceil(settle < 1 ? Math.min(16, delay) : delay));
    };
    if (pause && previous) {
      // Keep the last drawing until the new intent is stable. A replacement
      // cancels the pending tick and still reverses from the visible pose.
      last.current = { sprite, position: previous, looping: false };
      timer = window.setTimeout(tick, pause);
    } else tick();
    return () => window.clearTimeout(timer);
  }, [sprite, row, track, size, start, paused, thumbnail, onFrame, sheet, meeting, pose, failed, pace, begin, speed, cut]);
  useLayoutEffect(() => {
    if (!pace && !failed && track && last.current?.looping) onReady?.(track.duration);
  }, [onReady, track, sprite, row, failed, pace]);
  return <canvas ref={ref} width={size} height={size} role="img" aria-hidden={thumbnail} aria-busy={!track}
    aria-label={label ?? spriteLabels[row] ?? pose?.label} aria-description={failed ? "联动素材读取失败，已恢复待机" : undefined} />;
}
