// Portable role slots, in PNG order. The first seven are the original sprite format.
export const role = {
  idle: 0, work: 1, wait: 2, done: 3, sad: 4, wave: 5, sleep: 6,
  think: 7, cheer: 8, look: 9, reply: 10, stretch: 11, tired: 12,
} as const;
export const extras = [
  ["思考", "电脑原位，停下打字，微微抬头思考"],
  ["欢呼", "电脑原位，抬起双手欢呼，再放下"],
  ["探头", "电脑原位，从屏幕后探头看向用户"],
  ["回应", "电脑原位，面向用户挥手回应"],
  ["伸懒腰", "坐姿伸展双臂，放松回落"],
  ["犯困", "坐姿犯困，打个哈欠，准备躺下"],
];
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
