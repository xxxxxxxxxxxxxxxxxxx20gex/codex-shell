import { role, roleCount } from "./companion";

// Runtime-only rows. Keep the portable PNG's 13 editable tracks independent.
export const extra = {
  eager: roleCount, question: roleCount + 1, surprise: roleCount + 2, startle: roleCount + 3,
  curious: roleCount + 4, listening: roleCount + 5,
};

// Each sheet is decoded as a unit. Anchors refer to the original 240px frame,
// not its changing alpha bounds (ears, punctuation and jumps must not jitter).
export const pages = {
  seated: [
    { row: extra.eager, label: "期待", tag: "开心/期待_12弹", x: 120, y: 197, scale: 1.18 },
    { row: extra.question, label: "疑问", tag: "倾听/疑问_15弹", x: 111, y: 213, scale: 1.06 },
    { row: extra.surprise, label: "惊讶", tag: "倾听/惊讶_17弹", x: 119, y: 213, scale: 1.06 },
    { row: extra.startle, label: "吓一跳", tag: "倾听/惊讶_24弹", x: 113, y: 184, scale: 1.25 },
  ],
  lying: [
    { row: extra.curious, label: "睡眼惺忪", tag: "倾听/什么_3弹", x: 106, y: 186, scale: 1.2 },
    { row: extra.listening, label: "趴着听", tag: "倾听/我在听_2弹", x: 105, y: 187, scale: 1.1 },
  ],
};

export function pageFor(row: number) {
  if (row < roleCount) return;
  return Object.values(pages).find(page => page.some(item => item.row === row));
}

export const extraClips = Object.values(pages).flat().map(({ row, label, tag }) => ({
  row, name: `sprite:${row}`, label, tag: `小白/${tag}`,
}));

// A zero dwell lets the decoder's original frame delays determine a full cycle.
export const linkedPreview = { name: "联动", steps: [
  [role.work, 960], [role.sleep, 900], [extra.curious, 0], [extra.listening, 0], [role.idle, 420],
  [extra.eager, 0], [extra.question, 0], [extra.surprise, 0], [extra.startle, 0], [role.work, 960],
] };
