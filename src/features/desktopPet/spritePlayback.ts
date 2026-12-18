import { frameClock, loopDelays, originalDuration, type Timing } from "./spriteTiming";
import { atDesk, role } from "./companion";
import { actorOf, dog, pageFor, pages, whiteOnLeft } from "./dogAtlas";

export type Position = { row: number; frame: number; mirror?: boolean };
type Step = Position & { ms: number };
export type Pace = "auto" | "direct" | "gesture" | "notice" | "story" | "visit";
export type ScheduleEnd = (after: number, finish: () => void) => void;
export const switchPause = 300;
const handoffLimit = 2450;
// The media load watchdog must also leave time for the longest entrance.
export const stagedStartLimit = 3000 + switchPause + handoffLimit;

export function buffered(pace?: Pace) {
  return pace === "auto" || pace === "story" || pace === "visit";
}

// Repeat only seamless cycles, not a yawn, arrival or prop change.
const shortLoops = new Set([dog.handshake, dog.applause, dog.cheek, dog.poke, dog.ready]);
const idleLoops = new Set([dog.ears, dog.cushion, dog.pat, dog.rub, dog.cheek, dog.ready]);
type PlaybackTrack = Timing & { passes?: number };

// Derive a performance, not a new source sheet. Preserve slow expressions,
// breathing loops and explicit edits to the user's playback duration.
export function performanceTrack(track: Timing, row: number, pace?: Pace): PlaybackTrack {
  if (row === role.idle || row === role.sleep || track.customTiming || track.duration !== originalDuration(loopDelays(track))) return track;
  const { enter = 0, exit = 0 } = track;
  const delays = [...track.delays];
  const last = delays.length - exit - 1;
  for (let i = enter; i <= last; i++) {
    if (delays[i] < 140) delays[i] = Math.min(140, Math.max(90, Math.round(delays[i] * 1.3)));
  }
  const replay = pace === "visit" && idleLoops.has(row);
  if (pace === "notice") {
    // Keep the ear lift and the glint, shortening only the stationary holds.
    delays[enter] = Math.min(delays[enter], 170);
    delays[last] = Math.min(delays[last], 310);
    if (last === enter + 1) delays[last] = Math.max(delays[last], 720 - delays[enter]);
  } else if (replay || (pace === "story" && shortLoops.has(row))) {
    const cycle = originalDuration(delays.slice(enter, last + 1));
    const passes = replay ? Math.min(6, Math.ceil(4000 / cycle)) : Math.min(3, Math.ceil(1400 / cycle));
    return { ...track, delays, passes, duration: cycle * passes };
  } else if (!shortLoops.has(row)) {
    // Live cues own their repeat count. Seamless loops need no end hold.
    delays[last] = Math.max(delays[last], row === role.work ? 210 : 450);
  }
  return { ...track, delays, duration: originalDuration(delays.slice(enter, last + 1)) };
}

// Extra sheets join the base tracks at a loop pose, never midway through a
// shared transition. Partial moves keep their actual frame for reversal.
function junction(row: number) {
  const page = pageFor(row);
  return page === pages.lying ? role.sleep : page ? role.idle : row;
}

function baseTransition(tracks: Timing[], from: Position | undefined, destination: number) {
  const target = junction(destination);
  if (from && pageFor(from.row)) {
    const row = junction(from.row);
    from = { row, frame: tracks[row].enter ?? 0 };
  }
  const steps: Step[] = [];
  function append(row: number, start: number, end: number, direction = 1) {
    for (let i = start; i !== end; i += direction) steps.push({ row, frame: i, ms: tracks[row].delays[i] });
  }
  const work = tracks[role.work];
  const shared = work?.shared ?? 0;
  const toDesk = shared > 0 && atDesk(target);
  let behind = false;
  if (from) {
    const { row, frame } = from;
    const { delays, enter = 0, exit = 0 } = tracks[row];
    const end = delays.length - exit;
    if (row === target) {
      if (frame >= end) append(row, frame, end - 1, -1);
      else if (frame < enter) append(row, frame, enter);
      return steps;
    }
    behind = shared > 0 && atDesk(row);
    const outer = row === role.work ? shared : 0;
    if (frame < outer) {
      if (toDesk) append(row, frame, outer);
      else { append(row, frame, -1, -1); behind = false; }
    } else if (frame >= delays.length - outer) {
      if (toDesk) append(row, frame, delays.length - outer - 1, -1);
      else { append(row, frame, delays.length); behind = false; }
    } else if (row === role.look && target === role.reply && toDesk && frame >= enter && frame < end) {
      // Already facing the user: wave without ducking back behind the screen.
      return steps;
    } else if (frame < enter) append(row, frame, outer - 1, -1);
    else append(row, Math.max(end, frame), delays.length - outer);
  }
  if (behind && !toDesk) append(role.work, work.delays.length - shared, work.delays.length);
  if (!behind && toDesk) append(role.work, 0, shared);
  append(target, target === role.work ? shared : 0, tracks[target].enter ?? 0);
  return steps;
}

// The peek clip begins with white alone; the hug begins with yellow alone.
// Reversing the joining motion lets one dog stay behind when the other leaves.
export function transition(tracks: Timing[], from: Position | undefined, destination: number) {
  if (!from || actorOf(from.row) === actorOf(destination)) return baseTransition(tracks, from, destination);
  const source = actorOf(from.row);
  const target = actorOf(destination);
  const left = source === "双狗" ? from.mirror || whiteOnLeft.has(from.row) : whiteOnLeft.has(destination);
  const steps = baseTransition(tracks, from, role.idle);
  function meet(actor: "小白" | "小黄", entering: boolean) {
    const row = actor === "小白" ? dog.peek : left ? dog.reassure : dog.hug;
    if (entering && (destination === row || (actor === "小黄" && [dog.hug, dog.cuddle, dog.sleepyHug].includes(destination)))) return;
    const first = row === dog.reassure ? 5 : 0;
    // Include the ear settling after the jump and the landing after the run.
    const end = row === dog.peek ? 8 : row === dog.hug ? 7 : 11;
    const last = !entering && from?.row === row ? Math.min(from.frame, end) : end;
    for (let i = first; i <= last; i++) {
      steps.push({ row, frame: entering ? i : last - i + first, ms: row === dog.hug ? 80 : 100, mirror: row === dog.peek && left });
    }
  }
  if (source !== "双狗") meet(source, true);
  if (target !== "双狗") meet(target, false);
  return steps.concat(baseTransition(tracks, { row: role.idle, frame: tracks[role.idle].enter ?? 0 }, destination));
}

export function playbackClock(tracks: Timing[], from: Position | undefined, target: number, resume?: number,
  track: PlaybackTrack = tracks[target], { settle, pace }: { settle?: boolean; pace?: Pace } = {}) {
  const { enter = 0, exit = 0, duration, delays, passes = 1 } = track;
  const steps = resume === undefined ? transition(tracks, from, target) : [];
  let start = 0;
  if (resume !== undefined) {
    if (resume >= enter && resume < delays.length - exit) start = resume - enter;
    else {
      // Inspecting an exit in the editor: finish it, then enter once before looping.
      if (resume >= enter) {
        for (let i = resume; i < delays.length; i++) steps.push({ row: target, frame: i, ms: delays[i] });
        resume = 0;
      }
      for (let i = resume; i < enter; i++) steps.push({ row: target, frame: i, ms: delays[i] });
    }
  }
  // Gestures have already waited for intent, so ease the motion without a second pause.
  const relaxed = buffered(pace) || pace === "gesture" || pace === "notice";
  let crossing = false;
  if (relaxed) for (const step of steps) {
    step.ms = Math.max(60, Math.round(step.ms * 1.3));
    if (pageFor(step.row) !== pages.meeting) continue;
    crossing = true;
    // Preserve the shared glance before either dog leaves. The original peek
    // holds frame 8 for 800 ms; it used to get just one ordinary bridge tick.
    if (step.row === dog.peek && step.frame === 7) step.ms = 540;
    if ((step.row === dog.hug && step.frame === 7) || (step.row === dog.reassure && step.frame === 11)) step.ms = 260;
  }
  const total = steps.reduce((sum, step) => sum + step.ms, 0);
  const budget = Math.min(total, crossing ? handoffLimit : relaxed ? 1650 : 850);
  const loop = frameClock({ delays: loopDelays(track), duration: duration / passes }, start);
  return (elapsed: number) => {
    if (elapsed < budget) {
      // Scale cumulative integer time so the final boundary is exactly the
      // budget, even when many compressed steps have fractional lengths.
      let consumed = 0;
      for (const { row, frame, ms, mirror } of steps) {
        consumed += ms;
        const end = consumed * budget / total;
        if (elapsed < end) return { row, frame, mirror, remaining: end - elapsed, looping: false };
      }
    }
    if ((settle || pace === "story" || pace === "visit" || pace === "notice") && elapsed >= budget + duration) {
      return { row: target, frame: delays.length - exit - 1, remaining: 120, looping: true, resting: elapsed - budget - duration };
    }
    const { frame, remaining } = loop(elapsed - budget);
    return { row: target, frame: frame + enter, remaining, looping: true };
  };
}
