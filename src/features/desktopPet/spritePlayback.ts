import { frameClock, loopDelays, type Timing } from "./spriteTiming";

type Step = { row: number; frame: number; ms: number };
export type Position = { row: number; frame: number };

// All authored transitions meet at the same neutral pose. If the target changes
// halfway through an entrance, retrace only the part already seen (and vice versa).
export function transition(tracks: Timing[], from: Position | undefined, target: number) {
  const steps: Step[] = [];
  function append(row: number, start: number, end: number, direction = 1) {
    for (let i = start; i !== end; i += direction) steps.push({ row, frame: i, ms: tracks[row].delays[i] });
  }
  if (from) {
    const { row, frame } = from;
    const { delays, enter = 0, exit = 0 } = tracks[row];
    const end = delays.length - exit;
    if (row === target) {
      if (frame >= end) append(row, frame, end - 1, -1);
      else if (frame < enter) append(row, frame, enter);
      return steps;
    }
    if (frame < enter) append(row, frame, -1, -1);
    else append(row, Math.max(end, frame), delays.length);
  }
  append(target, 0, tracks[target].enter ?? 0);
  return steps;
}

export function playbackClock(tracks: Timing[], from: Position | undefined, target: number, resume?: number) {
  const track = tracks[target];
  const { enter = 0, exit = 0, duration, delays } = track;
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
  const total = steps.reduce((sum, step) => sum + step.ms, 0);
  // Even imported long holds must not block a new task or approval request.
  const budget = Math.min(total, 850);
  const loop = frameClock({ delays: loopDelays(track), duration }, start);
  return (elapsed: number) => {
    if (elapsed < budget) {
      let end = 0;
      for (const { row, frame, ms } of steps) {
        end += ms * budget / total;
        if (elapsed < end) return { row, frame, remaining: end - elapsed, looping: false };
      }
    }
    const { frame, remaining } = loop(elapsed - budget);
    return { row: target, frame: frame + enter, remaining, looping: true };
  };
}
