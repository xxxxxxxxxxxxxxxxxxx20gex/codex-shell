// One shared timeline per interaction; the companion starts later and finishes with the lead.
export type Motion = "hop" | "bounce" | "nod" | "send" | "catch" | "cuddle" | "puzzle" | "dance" | "doze";
export type Reaction = {
  motion: Motion;
  reply: Motion;
  duration: number;
  replyDelay: number;
  accent?: "heart" | "pair" | "question" | "note" | "sleep";
};

const greetings: readonly Reaction[] = [
  { motion: "hop", reply: "nod", duration: 900, replyDelay: 300 },
  { motion: "bounce", reply: "nod", duration: 1050, replyDelay: 410 },
];

const scenes: readonly Reaction[] = [
  { motion: "send", reply: "catch", duration: 1500, replyDelay: 830, accent: "heart" },
  { motion: "cuddle", reply: "cuddle", duration: 1600, replyDelay: 140, accent: "pair" },
  { motion: "puzzle", reply: "nod", duration: 1400, replyDelay: 650, accent: "question" },
  { motion: "dance", reply: "dance", duration: 1550, replyDelay: 110, accent: "note" },
  { motion: "doze", reply: "puzzle", duration: 1900, replyDelay: 660, accent: "sleep" },
];

export function createDogDeck() {
  let remaining: number[] = [];
  let previous = -1;
  return (dog: number) => {
    if (!remaining.length) remaining = Array.from({ length: scenes.length + 1 }, (_, i) => i);
    const choices = remaining.filter(id => id !== previous);
    previous = choices[Math.floor(Math.random() * choices.length)];
    remaining.splice(remaining.indexOf(previous), 1);
    return previous === 0 ? greetings[dog] : scenes[previous - 1];
  };
}
