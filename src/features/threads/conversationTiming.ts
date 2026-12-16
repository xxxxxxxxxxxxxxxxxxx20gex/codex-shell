import type { Turn } from "../../generated/app-server/v2/Turn";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function formatMessageTimestamp(timestamp: number | null) {
  if (timestamp === null) return null;
  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return [
    `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
  ].join(" ");
}

export function formatTurnDuration(durationMs: number, style: "compact" | "summary" = "compact") {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (style === "summary") {
    if (!minutes) return `${seconds}秒`;
    return seconds ? `${minutes}分钟 ${seconds}秒` : `${minutes}分钟`;
  }
  return minutes > 0 ? `${minutes}m ${pad(seconds)}s` : `${seconds}s`;
}

export function turnDurationMs(turn: Turn) {
  if (turn.durationMs !== null) return turn.durationMs;
  if (turn.startedAt === null || turn.completedAt === null) return null;
  return Math.max(0, (turn.completedAt - turn.startedAt) * 1000);
}
