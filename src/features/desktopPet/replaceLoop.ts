import { cell, columns, encodeSprite, readStrip, validateFrames, type Sprite } from "./sprite";
import { frameOffset, loopDelays, maxDuration, maxFrames, minimumDuration, originalDuration } from "./spriteTiming";

// Only change the selected loop. Pack into a fresh canvas: a failed edit must
// leave the current preview, its metadata and the saved character untouched.
export async function replaceLoop(sprite: Sprite, row: number, file: Blob) {
  const current = sprite.tracks[row];
  const { enter = 0, exit = 0 } = current;
  const duration = Math.max(columns * 20, current.duration);
  const beat = (i: number) => Math.round(duration * i / columns);
  const delays = [...current.delays.slice(0, enter), ...Array.from({ length: columns }, (_, i) => beat(i + 1) - beat(i)),
    ...current.delays.slice(current.delays.length - exit)];
  if (originalDuration(delays) > maxDuration) throw new Error("动作总时长超过 60 秒，请先缩短循环");
  const tracks: Sprite["tracks"] = sprite.tracks.map((track, index) => {
    if (index === row) return { ...track, useIdle: undefined, delays, duration, customTiming: true };
    if (row === 0 && track.useIdle) return { ...track, delays, duration: Math.max(track.duration, minimumDuration(delays)) };
    return track;
  });
  const total = frameOffset(tracks, tracks.length);
  if (total > maxFrames) throw new Error(`替换后超过 ${maxFrames} 帧`);
  const strip = await readStrip(file);
  const canvas = document.createElement("canvas");
  canvas.width = columns * cell;
  canvas.height = Math.ceil(total / columns) * cell;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建精灵图画布");
    const delta = loopDelays(current).length - columns;
    let out = 0;
    tracks.forEach((track, r) => {
      if (track.useIdle) return;
      const offset = frameOffset(sprite.tracks, r);
      track.delays.forEach((_, i) => {
        const insert = r === row && i >= enter && i < enter + columns;
        const source = insert ? i - enter : offset + i + (r === row && i >= enter + columns ? delta : 0);
        const width = insert ? columns : sprite.columns;
        ctx.drawImage(insert ? strip : sprite.canvas, source % width * cell, Math.floor(source / width) * cell, cell, cell,
          out % columns * cell, Math.floor(out / columns) * cell, cell, cell);
        out++;
      });
    });
    validateFrames(ctx, tracks);
    return { ...await encodeSprite(canvas, tracks), pack: sprite.pack };
  } finally { strip.close(); }
}
