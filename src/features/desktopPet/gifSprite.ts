import { cell, columns, encodeSprite, rows, validateFrames } from "./sprite";
import { maxDuration, maxFrames, originalDuration, type Timing } from "./spriteTiming";

async function openGif(file: Blob, standalone: boolean) {
  if (file.size > 2 * 1024 * 1024) throw new Error("单个 GIF 不能超过 2 MiB");
  const data = await file.arrayBuffer();
  const header = new DataView(data);
  if (data.byteLength < 13 || !/^GIF8[79]a$/.test(new TextDecoder().decode(data.slice(0, 6)))) throw new Error("请选择 GIF 动图");
  const width = header.getUint16(6, true), height = header.getUint16(8, true);
  if (!width || !height || Math.max(width, height) > 1024) throw new Error("GIF 宽高须在 1–1024 像素内");
  const decoder = new ImageDecoder({ data, type: "image/gif", preferAnimation: true });
  try {
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (count < (standalone ? 1 : 2)) throw new Error("需要至少两帧的 GIF 动图");
    if (width * height * count > 32_000_000) throw new Error("GIF 解码尺寸过大，请先缩小图片");
    return { decoder, count, width, height };
  } catch (error) {
    decoder.close();
    throw error;
  }
}

export async function decodeGifs(files: Blob[], signal: AbortSignal, labels: string[], standalone = false) {
  if (typeof ImageDecoder === "undefined" || !await ImageDecoder.isTypeSupported("image/gif")) {
    throw new Error("当前环境不支持 GIF 解码，请更新 WebView2 后重试");
  }
  const sources: (Awaited<ReturnType<typeof openGif>> | undefined)[] = [];
  let total = 0, row = 0;
  try {
    for (row = 0; row < files.length; row++) {
      signal.throwIfAborted();
      if (row && files[row] === files[0]) { sources.push(undefined); continue; }
      const source = await openGif(files[row], standalone);
      sources.push(source);
      total += source.count;
      const limit = standalone ? 300 : maxFrames;
      if (total > limit) throw new Error(`动作合计不能超过 ${limit} 帧，请换用较短的 GIF`);
    }
    const canvas = document.createElement("canvas");
    canvas.width = columns * cell;
    canvas.height = Math.ceil(total / columns) * cell;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建精灵图画布");
    ctx.imageSmoothingQuality = "high";
    const tracks: Timing[] = [];
    let index = 0;
    for (row = 0; row < sources.length; row++) {
      const source = sources[row];
      if (!source) { tracks.push({ ...tracks[0], useIdle: true }); continue; }
      const { decoder, count, width, height } = source;
      // Keep a fixed canvas transform across the whole action so jumps aren't recentered.
      const scale = (cell - 16) / Math.max(width, height);
      const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
      const delays: number[] = [];
      for (let i = 0; i < count; i++, index++) {
        signal.throwIfAborted();
        const { image } = await decoder.decode({ frameIndex: i });
        try {
          const x = (index % columns) * cell + Math.floor((cell - w) / 2);
          const y = Math.floor(index / columns) * cell + Math.floor((cell - h) / 2);
          ctx.drawImage(image, x, y, w, h);
          delays.push(image.duration ? Math.max(10, Math.round(image.duration / 1000)) : 100);
        } finally { image.close(); }
      }
      const duration = originalDuration(delays);
      if (duration > maxDuration) throw new Error("请使用单轮不超过 60 秒的 GIF");
      tracks.push({ delays, duration });
      decoder.close();
      sources[row] = undefined;
    }
    signal.throwIfAborted();
    if (standalone) {
      // GIFs can have a transparent lead-in. Keep its timing, but reject empty media.
      const visible = tracks[0].delays.some((_, frame) => ctx.getImageData(frame % columns * cell,
        Math.floor(frame / columns) * cell, cell, cell).data.some((value, i) => i % 4 === 3 && value > 0));
      if (!visible) throw new Error("没有可见的画面");
    } else validateFrames(ctx, tracks);
    return { canvas, tracks };
  } catch (error) {
    if (row >= files.length || signal.aborted) throw error;
    const detail = error instanceof Error && !(error instanceof DOMException) ? error.message : "GIF 解码失败，请更换文件";
    throw new Error(`${labels[row]}：${detail}`);
  } finally { sources.forEach(source => source?.decoder.close()); }
}

export async function gifSprite(files: Blob[], signal: AbortSignal) {
  const { canvas, tracks } = await decodeGifs(files, signal, rows.map(r => r.label));
  return encodeSprite(canvas, tracks);
}
