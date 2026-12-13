import type { Motion, Reaction } from "./workspaceDogActions";

export type DogScene = { dog: number; action: Reaction };
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const wave = (t: number) => Math.sin(Math.PI * clamp(t));
const ease = (t: number) => (1 - Math.cos(Math.PI * clamp(t))) / 2;

// All clips start and end at the resting pose. Angles are in radians; distances in artwork pixels.
export function poseAt(motion: Motion | "pet" | undefined, t: number) {
  const p = wave(t);
  const hold = ease(t * 4) * ease((1 - t) * 4);
  const beat = Math.sin(t * Math.PI * 4) * hold;
  const pose = { x: 0, y: 0, head: 0, tilt: 0, ear: 0, paw: 0, step: 0, eyes: false, smile: false };
  switch (motion) {
    case "hop": case "bounce": {
      const phase = motion === "hop" ? t : t * 2 % 1;
      const lift = wave((phase - .15) / .62);
      pose.y = 5 * wave(phase / .16) - 11 * lift + 3 * wave((phase - .77) / .23);
      pose.ear = .65 * wave((phase - .3) / .64);
      pose.paw = 1.55 * lift;
      pose.step = 4 * lift;
      pose.tilt = -.14 * lift;
      pose.smile = lift > .2;
      break;
    }
    case "nod": pose.head = 6 * p; pose.tilt = .12 * p; pose.eyes = p > .78; break;
    case "send": case "catch":
      pose.paw = (motion === "send" ? wave(t / .74) : p) * 1.4;
      pose.tilt = -.18 * p; pose.head = -3 * p; pose.smile = p > .35;
      break;
    case "cuddle":
      pose.x = 13 * hold; pose.head = 3 * hold; pose.tilt = .16 * hold;
      pose.eyes = hold > .72; pose.paw = 1.18 * hold; pose.step = 3 * beat;
      break;
    case "puzzle": pose.tilt = -.38 * hold + .1 * beat; pose.ear = .8 * hold; pose.paw = .5 * p; break;
    case "dance":
      pose.x = 4 * beat; pose.tilt = .24 * beat; pose.step = 6 * beat;
      pose.y = -4 * Math.abs(beat); pose.ear = .55 * Math.abs(beat);
      pose.paw = hold + .65 * beat; pose.smile = p > .25;
      break;
    case "doze":
      pose.head = 10 * hold; pose.y = 12 * hold; pose.eyes = hold > .36;
      pose.tilt = -.21 * hold; pose.ear = -.36 * hold; break;
    case "pet": pose.head = 5; pose.tilt = .18; pose.eyes = true; pose.ear = -.22; break;
  }
  return pose;
}

const ink = "#493b34";
const red = "#eb706d";
const paths = new Map<string, Path2D>();
type Pen = CanvasRenderingContext2D;

function shape(c: Pen, d: string, fill: string, stroke = ink) {
  // Only literal outlines are cached, never frame coordinates.
  let path = paths.get(d);
  if (!path) { path = new Path2D(d); paths.set(d, path); }
  if (fill) { c.fillStyle = fill; c.fill(path); }
  if (stroke) { c.strokeStyle = stroke; c.stroke(path); }
}

function oval(c: Pen, x: number, y: number, w: number, h: number, color: string) {
  c.beginPath(); c.ellipse(x, y, w, h, 0, 0, Math.PI * 2); c.fillStyle = color; c.fill();
}

function puppy(c: Pen, white: boolean, pose: ReturnType<typeof poseAt>, clock: number, look: number) {
  const fur = white ? "#fffaf1" : "#f2d39d";
  const breath = Math.sin(clock * .0023) * .85;
  c.save();
  c.translate(white ? 119 : 43, 106); c.scale(white ? -.91 : 1, white ? .91 : 1);
  c.translate(pose.x, 0);
  oval(c, 0, 1, 22 + Math.min(0, pose.y) * .55, 2.4, "#90776032");
  c.translate(0, Math.min(0, pose.y));
  c.save(); c.translate(-14, -14); c.rotate(Math.sin(clock * .009) * .31);
  shape(c, "M0 4 Q-15 4 -14 -6 C-13 -12 -8 -10 -7 -7 Q-6 -3 0 -4", fur);
  c.restore();
  for (const side of [-1, 1]) {
    c.save(); c.translate(side * 10, -Math.max(0, side * pose.step)); c.scale(side, 1);
    shape(c, "M-7 -13 Q-9 0 -3 0 C8 2 11 -1 6 -11 L4 -16Z", fur); c.restore();
  }
  c.scale(1, 1 - Math.max(0, pose.y) / 42);
  shape(c, "M-13 -43 C-17 -34 -25 -15 -15 -8 Q-1 -2 15 -8 C24 -15 17 -33 13 -43Z", fur);
  if (!white) shape(c, "M-16 -36 Q-4 -30 16 -36", "", red);
  c.restore();
  c.save(); c.translate(white ? 119 : 43, 106); c.scale(white ? -.91 : 1, white ? .91 : 1);
  c.translate(pose.x, pose.y);
  c.save(); c.translate(0, -58 + pose.head + breath); c.rotate(pose.tilt + look * .14);
  for (const side of [-1, 1]) {
    c.save(); c.translate(side * 16, -14); c.scale(side, 1); c.rotate(pose.ear + .05 * breath);
    const ear = white ? "M-6 3 C-9 -9 2 -17 6 -10 Q15 -10 10 -2 L5 6Z"
      : side === -1 ? "M-5 -3 C8 -9 24 7 22 17 C21 26 10 26 5 13Z"
      : "M-6 4 C-8 -6 1 -24 9 -16 Q17 -8 6 6Z";
    shape(c, ear, fur);
    c.restore();
  }
  shape(c, white
    ? "M-24 -11 Q-26 -19 -17 -18 Q-13 -25 -6 -21 Q1 -26 7 -21 Q15 -24 18 -17 Q27 -17 25 -9 Q32 -4 28 2 Q33 10 25 13 Q25 20 17 19 Q12 25 5 22 Q-4 26 -10 22 Q-19 24 -21 17 Q-31 16 -27 8 Q-34 1 -27 -4 Q-30 -10 -24 -11Z"
    : "M-24 -11 C-19 -23 10 -25 21 -15 C28 -9 32 8 25 15 C17 25 -13 26 -23 17 C-31 10 -29 -4 -24 -11Z", fur);
  c.translate(3 + look * 2, 3);
  for (const side of [-1, 1]) {
    c.save(); c.translate(side * 10, 0);
    if (pose.eyes || clock % 4800 > 4650) shape(c, "M-2 0 Q0 2 2 0", "");
    else oval(c, 0, 0, 1.85, 2.35, ink);
    if (pose.smile || pose.eyes) oval(c, side * 4, 5, 3.5, 1.9, "#f29b8988");
    c.restore();
  }
  oval(c, 0, 4, 2.8, 2, ink);
  if (pose.smile) shape(c, "M-4 8 Q0 20 4 8Z", red);
  shape(c, "M-6 7 Q-3 11 0 6 Q3 11 6 7", ""); c.restore();
  for (const side of [-1, 1]) {
    c.save(); c.translate(side * 15, -28 - pose.y * .32); c.scale(side, 1);
    c.rotate(.69 - pose.paw * (side === 1 ? 1.6 : 1));
    shape(c, "M-5 1 C-7 8 -6 17 1 16 Q9 15 5 0", fur); c.restore();
  }
  c.restore();
}

export function paintDogs(c: Pen, scene: DogScene | null, pressed: number | null, elapsed: number, clock: number, look: number) {
  c.clearRect(0, 0, 162, 123); c.lineWidth = 2.25; c.lineJoin = c.lineCap = "round";
  for (const dog of [0, 1]) {
    const lead = dog === scene?.dog;
    const delay = lead ? 0 : scene?.action.replyDelay ?? 0;
    const t = scene ? clamp((elapsed - delay) / (scene.action.duration - delay)) : 0;
    const motion = dog === pressed ? "pet" : lead ? scene?.action.motion : scene?.action.reply;
    puppy(c, dog === 1, poseAt(motion, t), clock + dog * 2100, dog ? -look : look);
  }
  const accent = pressed !== null ? "pair" : scene?.action.accent;
  if (!accent) return;
  const t = scene ? clamp(elapsed / scene.action.duration) : .5;
  const direction = (pressed ?? scene?.dog) ? -1 : 1;
  c.save(); c.globalAlpha = ease(t * 6) * ease((1 - t) * 6);
  if (accent === "heart") {
    const flight = ease((t - .2) / .54);
    c.translate(81 + direction * (flight - .5) * 41, 68 - wave(flight) * 50);
  } else c.translate(81 - (accent === "pair" ? 0 : direction * 9), 18 - 5 * wave(t));
  c.rotate(.14 * Math.sin(t * 9));
  if (accent === "pair" || accent === "heart") shape(c, "M0 7 C-20 -5 -6 -12 0 -5 C6 -13 19 -5 0 7Z", red, "");
  else {
    const d = accent === "note" ? "M-4 5 V-5 L6 -7 V3 M6 3 a2 1.6 0 1 0 0 1 M-4 5 a2 1.6 0 1 0 0 1"
      : accent === "sleep" ? "M-7 1 h5 l-5 6 h5 M1 -7 h7 l-7 8 h7" : "M-4 -4 C-3 -12 9 -7 3 -2 L0 1 V2 M0 7 v.2";
    shape(c, d, "", "#ac8971");
  }
  c.restore();
}
