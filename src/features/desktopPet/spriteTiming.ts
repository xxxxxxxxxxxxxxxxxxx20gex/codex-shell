export type Timing = { delays: number[]; duration: number; useIdle?: true };
export const maxFrames = 240;
export const maxDuration = 60_000;

export function originalDuration(delays: number[]) {
  return delays.reduce((sum, delay) => sum + delay, 0);
}

export function minimumDuration(delays: number[]) {
  return Math.min(originalDuration(delays), delays.length * 20);
}

export function frameOffset(tracks: Timing[], row: number) {
  if (tracks[row]?.useIdle) return 0;
  let offset = 0;
  for (let i = 0; i < row; i++) if (!tracks[i].useIdle) offset += tracks[i].delays.length;
  return offset;
}

export function frameClock({ delays, duration }: Timing, start: number) {
  const scale = duration / originalDuration(delays);
  let elapsed = 0;
  const ends = delays.map((_, i) => elapsed += delays[(i + start) % delays.length] * scale);
  ends[ends.length - 1] = duration;
  return (ms: number) => {
    const phase = ms % duration;
    const index = ends.findIndex(end => end > phase);
    return { frame: (start + index) % delays.length, remaining: ends[index] - phase };
  };
}

// Private ancillary PNG chunk: keep original delays and the user's cycle length together.
const timingTag = 0x787a4654; // xzFT
export const maxTimingBytes = 8192;

function checksum(data: Uint8Array) {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

export function withTiming(png: Blob, tracks: Timing[]) {
  const payload = new TextEncoder().encode(JSON.stringify(tracks.map(t => t.useIdle ? { useIdle: true, duration: t.duration } : t)));
  const chunk = new Uint8Array(payload.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length);
  view.setUint32(4, timingTag);
  chunk.set(payload, 8);
  view.setUint32(chunk.length - 4, checksum(chunk.subarray(4, -4)));
  return new Blob([png.slice(0, 33), chunk, png.slice(33)], { type: "image/png" });
}

function readTracks(data: Uint8Array, count: number): Timing[] {
  const invalid = new Error("精灵图动作时长信息无效，请重新导出");
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(data)); }
  catch { throw invalid; }
  if (!Array.isArray(raw) || raw.length !== count) throw invalid;
  let total = 0;
  const tracks: Timing[] = [];
  for (const item of raw) {
    const useIdle = item?.useIdle === true;
    const delays: number[] = useIdle ? tracks[0]?.delays : item?.delays;
    const duration = item?.duration;
    if (!Array.isArray(delays) || delays.length < 2) throw invalid;
    if (!useIdle) total += delays.length;
    if (total > maxFrames || !delays.every(ms => Number.isInteger(ms) && ms >= 10) || originalDuration(delays) > maxDuration ||
      !Number.isInteger(duration) || duration < minimumDuration(delays) || duration > maxDuration) throw invalid;
    tracks.push(useIdle ? { useIdle, delays, duration } : { delays, duration });
  }
  return tracks;
}

export function pngTiming(view: DataView, count: number, png: Blob) {
  let tracks: Timing[] | undefined;
  for (let pos = 8; pos + 12 <= view.byteLength;) {
    const length = view.getUint32(pos);
    const tag = view.getUint32(pos + 4);
    const end = pos + 8 + length;
    if (tag === 0x6163544c) throw new Error("请选择静态 PNG，不支持 APNG");
    if (end + 4 > view.byteLength) throw new Error("PNG 文件不完整");
    if (tag === timingTag) {
      if (tracks || length + 12 > maxTimingBytes) throw new Error("精灵图动作信息异常");
      const bytes = new Uint8Array(view.buffer, view.byteOffset + pos + 4, length + 4);
      if (checksum(bytes) !== view.getUint32(end)) throw new Error("精灵图动作信息已损坏");
      tracks = readTracks(bytes.subarray(4), count);
      png = new Blob([png.slice(0, pos), png.slice(end + 4)], { type: "image/png" });
    }
    pos = end + 4;
  }
  return { tracks, png };
}
