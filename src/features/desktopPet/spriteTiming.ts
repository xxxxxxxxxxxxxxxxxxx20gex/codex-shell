import { role, roleCount } from "./companion";

// duration controls only the repeating section; entrances/exits retain their own beat.
export type Timing = { delays: number[]; duration: number; customTiming?: true; useIdle?: true; enter?: number; exit?: number; shared?: number };
export const maxFrames = 240;
export const maxDuration = 60_000;

export function originalDuration(delays: number[]) {
  return delays.reduce((sum, delay) => sum + delay, 0);
}

export function minimumDuration(delays: number[]) {
  return Math.min(originalDuration(delays), delays.length * 20);
}

export function loopDelays({ delays, enter = 0, exit = 0 }: Timing) {
  return delays.slice(enter, delays.length - exit);
}

export function setLoop(track: Timing, first: number, last: number): Timing {
  const next: Timing = { delays: track.delays, duration: originalDuration(track.delays.slice(first, last + 1)) };
  if (first) next.enter = first;
  if (last + 1 < track.delays.length) next.exit = track.delays.length - last - 1;
  if (track.shared && next.enter && next.exit) next.shared = Math.min(track.shared, next.enter, next.exit);
  return next;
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

export type SpritePack = "white-v1" | "friends-v1";

export function withTiming(png: Blob, tracks: Timing[], pack?: SpritePack) {
  const payload = new TextEncoder().encode(JSON.stringify(tracks.map((t, i) => t.useIdle ? { useIdle: true, duration: t.duration } :
    pack && !i ? { ...t, pack } : t)));
  const chunk = new Uint8Array(payload.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length);
  view.setUint32(4, timingTag);
  chunk.set(payload, 8);
  view.setUint32(chunk.length - 4, checksum(chunk.subarray(4, -4)));
  return new Blob([png.slice(0, 33), chunk, png.slice(33)], { type: "image/png" });
}

function readTracks(data: Uint8Array, count: number): { tracks: Timing[]; pack?: SpritePack } {
  const invalid = new Error("精灵图动作时长信息无效，请重新导出");
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(data)); }
  catch { throw invalid; }
  if (!Array.isArray(raw) || ![count, count + 1, roleCount].includes(raw.length)) throw invalid;
  let total = 0;
  const tracks: Timing[] = [];
  for (const item of raw) {
    const useIdle = item?.useIdle === true;
    const delays: number[] = useIdle ? tracks[0]?.delays : item?.delays;
    const duration = item?.duration;
    if (!Array.isArray(delays) || delays.length < 2 || (useIdle && (item.enter !== undefined || item.exit !== undefined))) throw invalid;
    if (!useIdle) total += delays.length;
    const { enter = 0, exit = 0 } = item;
    if (total > maxFrames || !delays.every(ms => Number.isInteger(ms) && ms >= 10) || originalDuration(delays) > maxDuration ||
      !Number.isInteger(enter) || !Number.isInteger(exit) || enter < 0 || exit < 0 || enter + exit >= delays.length) throw invalid;
    const track: Timing = { delays, duration };
    if (item.customTiming === true) track.customTiming = true;
    if (useIdle) track.useIdle = true;
    if (enter) track.enter = enter;
    if (exit) track.exit = exit;
    if (item.shared !== undefined) {
      if (tracks.length !== role.work || raw.length !== roleCount || !Number.isInteger(item.shared) ||
        item.shared < 1 || item.shared > Math.min(enter, exit)) throw invalid;
      track.shared = item.shared;
    }
    if (!Number.isInteger(duration) || duration < minimumDuration(loopDelays(track)) || duration > maxDuration) throw invalid;
    tracks.push(track);
  }
  const pack: unknown = raw.length === roleCount && raw[0].pack;
  return { tracks, pack: pack === "white-v1" || pack === "friends-v1" ? pack : undefined };
}

export function pngTiming(view: DataView, count: number, png: Blob) {
  let tracks: Timing[] | undefined;
  let pack: SpritePack | undefined;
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
      ({ tracks, pack } = readTracks(bytes.subarray(4), count));
      png = new Blob([png.slice(0, pos), png.slice(end + 4)], { type: "image/png" });
    }
    pos = end + 4;
  }
  return { tracks, png, pack };
}
