// Portable role slots, in PNG order. The first seven are the original sprite format.
export const role = {
  idle: 0, work: 1, wait: 2, done: 3, sad: 4, wave: 5, sleep: 6,
  think: 7, cheer: 8, look: 9, reply: 10, stretch: 11, tired: 12,
} as const;
export const extras = ["思考", "欢呼", "探头", "回应", "伸懒腰", "犯困"];
export const roleCount = 7 + extras.length;

export function atDesk(row: number) {
  return row === role.work || (row >= role.think && row <= role.reply);
}

// Preview dwell starts at the first loop frame, never during an entrance.
export const rehearsals = [
  { name: "工作链", steps: [[0, 540], [1, 1920], [7, 1200], [1, 1440], [8, 1500], [0, 720]] },
  { name: "休息链", steps: [[0, 500], [11, 1300], [12, 1800], [6, 2240], [0, 900]] },
  { name: "互动链", steps: [[1, 1200], [9, 480], [10, 1200], [1, 1300]] },
];
