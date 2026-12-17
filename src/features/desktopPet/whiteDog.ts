import { gifSprite } from "./gifSprite";
import { gifBlob } from "./PetImage";
import { cell, columns, encodeSprite, validateFrames } from "./sprite";
import { frameOffset, originalDuration, type Timing } from "./spriteTiming";

// Choreography for the bundled artwork only. Coordinates are in its 240px GIF space.
const sources = ["待机/坐起_19弹", "开心/完成_3弹", "倾听/盯_19弹", "开心/好的_17弹", "害羞/不了不了_7弹", "打招呼/挥手_17弹"];
type Paint = (ctx: CanvasRenderingContext2D) => void;
type Frame = { paint: Paint; ms: number };

export async function whiteDog(signal: AbortSignal) {
  const files: Blob[] = [];
  for (const tag of sources) {
    signal.throwIfAborted();
    files.push(await gifBlob(`小白/${tag}`));
  }
  const { canvas, tracks } = await gifSprite(files, signal);
  const frames: Frame[] = [];
  const timing: Timing[] = [];
  function action(loop: Frame[], exit: Frame[] = []) {
    const sequence = [...exit].reverse().concat(loop, exit);
    frames.push(...sequence);
    const track: Timing = { delays: sequence.map(f => f.ms), duration: originalDuration(loop.map(f => f.ms)) };
    if (exit.length) track.enter = track.exit = exit.length;
    timing.push(track);
  }
  function source(row: number, frame: number, dx = 0, dy = 0, height = 1): Frame {
    const index = frameOffset(tracks, row) + frame;
    const x = index % columns * cell + 8, y = Math.floor(index / columns) * cell + 8;
    return { ms: tracks[row].delays[frame], paint(ctx) {
      ctx.drawImage(canvas, x, y, 240, 240, dx, dy + 204 * (1 - height), 240, 240 * height);
    } };
  }
  // The last sit-up frame is the common pose. Hold the feet still during breathing.
  function breathe(frame: number, amplitude: number) {
    return Array.from({ length: 16 }, (_, i) => ({ ...source(0, frame, 0, 0, 1 + amplitude * (1 - Math.cos(i * Math.PI / 8))), ms: 140 }));
  }
  action(breathe(9, .012));

  // The laptop is already baked into the typing frames. Cut it out once, then
  // lower its lid in front of the seated pose before sliding the closed prop away.
  const laptop = document.createElement("canvas");
  laptop.width = 240; laptop.height = 240;
  const mask = laptop.getContext("2d");
  if (!mask) throw new Error("无法提取电脑图层");
  mask.clip(new Path2D("M79 173 L101 173 L109 130 L192 130 L180 188 L100 188 Z"));
  source(1, 0).paint(mask);
  const close: Frame[] = [source(1, 12, 0, 17), source(1, 13, 0, 17), source(1, 14, 0, 17)];
  close[0].ms = 80;
  for (let i = 0; i <= 10; i++) {
    const fold = Math.min(1, i / 5);
    const slide = Math.max(0, (i - 5) / 5);
    const height = 58 - 51 * fold ** 2;
    close.push({ ms: 36, paint(ctx) {
      source(0, 9, -5 * (1 - fold), 0, .9 + .1 * fold).paint(ctx);
      ctx.globalAlpha = 1 - slide ** 2;
      ctx.drawImage(laptop, 78, 130, 114, 58, 78 + 48 * slide ** 2, 205 - height, 114 - 12 * fold, height);
    } });
  }
  action(Array.from({ length: 12 }, (_, i) => source(1, i, 0, 17)), close);
  for (let row = 2; row < tracks.length; row++) {
    action(tracks[row].delays.map((_, i) => source(row, i)), [{ ...source(0, 9), ms: 70 }]);
  }
  action(breathe(0, .024), Array.from({ length: 9 }, (_, i) => ({ ...source(0, i + 1), ms: 62 })));

  const sheet = document.createElement("canvas");
  sheet.width = columns * cell;
  sheet.height = Math.ceil(frames.length / columns) * cell;
  const ctx = sheet.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("无法创建精灵图画布");
  frames.forEach(({ paint }, i) => {
    ctx.save();
    ctx.translate(i % columns * cell + cell / 2, Math.floor(i / columns) * cell + 209);
    ctx.scale(1.25, 1.25);
    ctx.translate(-120, -204);
    paint(ctx);
    ctx.restore();
  });
  validateFrames(ctx, timing);
  return encodeSprite(sheet, timing);
}
