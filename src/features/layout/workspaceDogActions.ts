// One shared timeline per interaction; the companion starts later and finishes with the lead.
type Greeting = { motion: "hop" | "bounce"; duration: number; replyDelay: number };

export const dogGreetings: readonly Greeting[] = [
  { motion: "hop", duration: 900, replyDelay: 300 },
  { motion: "bounce", duration: 1050, replyDelay: 410 },
];
