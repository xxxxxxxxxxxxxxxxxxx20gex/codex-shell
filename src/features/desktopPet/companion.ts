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
