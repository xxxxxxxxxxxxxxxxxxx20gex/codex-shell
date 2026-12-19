import { decodeGifs } from "./gifSprite";
import { gifBlob } from "./PetImage";
import { cell, columns, encodeSprite, validateFrames } from "./sprite";
import { frameOffset, maxFrames, originalDuration, type Timing } from "./spriteTiming";
import { role, roleCount } from "./companion";
import { baseSources as sources } from "./dogAtlas";

// Choreography for the bundled artwork only. Coordinates are in its 240px GIF space.
type Paint = (ctx: CanvasRenderingContext2D) => void;
type Frame = { paint: Paint; ms: number };

// Only the immutable, bundled sheet is shared. Edits use a new canvas or
// track array, and closing both previews must not pin the large bitmap.
let staged: { canvas: WeakRef<HTMLCanvasElement>; tracks: Timing[] } | undefined;

export async function whiteDog(signal: AbortSignal, pack: "white-v1" | "friends-v1") {
  const { canvas, tracks } = await stageDog(signal);
  return { ...await encodeSprite(canvas, tracks), pack };
}

export async function stageDog(signal: AbortSignal) {
  signal.throwIfAborted();
  const existing = staged?.canvas.deref();
  if (existing && staged) return { canvas: existing, tracks: staged.tracks, columns };
  const files: Blob[] = [];
  for (const tag of sources) {
    signal.throwIfAborted();
    files.push(await gifBlob(`小白/${tag}`));
  }
  const { canvas, tracks } = await decodeGifs(files, signal, sources);
  const frames: Frame[] = [];
  const timing: Timing[] = [];
  function action(loop: Frame[], exit: Frame[] = [], enter = [...exit].reverse()) {
    const sequence = enter.concat(loop, exit);
    frames.push(...sequence);
    const track: Timing = { delays: sequence.map(f => f.ms), duration: originalDuration(loop.map(f => f.ms)) };
    if (exit.length) track.exit = exit.length;
    if (enter.length) track.enter = enter.length;
    timing.push(track);
  }
  function source(row: number, frame: number, dx = 0, dy = 0, height = 1): Frame {
    if (frame >= tracks[row].delays.length) throw new Error(`内置动作帧不足：${sources[row]}`);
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
  timing[role.work].shared = close.length - 3;
  const sit = { ...source(0, 9), ms: 60 };
  const settle = { ...source(0, 9, 0, 0, .94), ms: 65 };
  const wave = tracks[5].delays.map((_, i) => source(5, i, 0, -8));
  for (let row = 2; row <= 5; row++) {
    const loop = row === 5 ? wave : tracks[row].delays.map((_, i) => source(row, i, 0, row === 3 ? -8 : 0));
    action(loop, [settle, sit]);
  }
  action(breathe(0, .024), Array.from({ length: 9 }, (_, i) => ({ ...source(0, i + 1), ms: 62 })));

  // The desk tracks start behind the open screen. Keep the same foreground
  // when borrowing a pose from a clip that was drawn without a laptop.
  function desk(pose: Frame, ms: number): Frame {
    return { ms, paint(ctx) { pose.paint(ctx); ctx.drawImage(laptop, 0, 17); } };
  }
  const peek = { ...source(1, 14, 0, 17), ms: 105 };
  const rise = desk(source(0, 9, -5, 0, .91), 90);
  const study = (height: number, ms: number) => desk(source(0, 9, -5, 0, height), ms);
  action([study(.92, 250), study(.94, 180), study(.96, 460), study(.94, 310)], [rise, peek]);
  const celebrate = (i: number, ms: number) => ({ ...source(1, i, 0, 17), ms });
  action([celebrate(15, 120), celebrate(16, 100), celebrate(17, 430), celebrate(16, 100)], [celebrate(15, 100), peek]);
  action([study(.97, 170), study(1, 310)], [rise]);
  action(wave.map(frame => desk(frame, frame.ms)), [rise]);

  // Raise both arms, then settle before the yawn. The sleepy clip uses a
  // different baseline, so align its feet rather than centering each frame.
  const reach = (h: number, ms: number) => ({ ...source(3, 1, 0, -8, h), ms });
  action([reach(.96, 120), reach(1.04, 130), reach(1.1, 140), reach(1.13, 490),
    reach(1.08, 140), reach(1, 140), reach(.96, 140)], [settle, sit]);
  const yawn = tracks[6].delays.map((_, i) => source(6, i, 4, 20));
  action(yawn, [settle, sit]);
  if (frames.length > maxFrames || timing.length !== roleCount) throw new Error("内置动作包与精灵图规格不符");
  signal.throwIfAborted();

  const sheet = document.createElement("canvas");
  sheet.width = columns * cell;
  sheet.height = Math.ceil(frames.length / columns) * cell;
  const ctx = sheet.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("无法创建精灵图画布");
  frames.forEach(({ paint }, i) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(i % columns * cell, Math.floor(i / columns) * cell, cell, cell);
    ctx.clip();
    ctx.translate(i % columns * cell + cell / 2, Math.floor(i / columns) * cell + 209);
    ctx.scale(1.25, 1.25);
    ctx.translate(-120, -204);
    paint(ctx);
    ctx.restore();
  });
  validateFrames(ctx, timing);
  staged = { canvas: new WeakRef(sheet), tracks: timing };
  return { canvas: sheet, tracks: timing, columns };
}
