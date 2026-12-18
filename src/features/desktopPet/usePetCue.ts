import { useCallback, useEffect, useState } from "react";
import { clipTime, maxClipTime } from "./petRules";
import { stagedStartLimit, type ScheduleEnd } from "./spritePlayback";
import type { Gesture } from "./usePetGestures";

type CueKind = Gesture | "approval" | "break" | "meal" | "idle" | "visit" | "initial" | "transition";
type Cue = { kind: CueKind; name: string; until: number; ready?: (duration: number, schedule?: ScheduleEnd) => void; next?: () => Cue };

// A cue expires rather than queuing behind another gesture. Late image loads cannot extend its successor.
export function usePetCue(hidden: boolean, staged = false) {
  const [cue, setCue] = useState<Cue | null>(null);
  const clear = useCallback((kind?: CueKind) => {
    setCue(current => !kind || current?.kind === kind ? null : current);
  }, []);
  const play = useCallback((kind: CueKind, name: string, minimum = 1800, ...follow: string[]) => {
    function step(clip: string, index: number): Cue {
      const startup = staged ? stagedStartLimit : kind === "click" ? 5000 : 3000;
      const item: Cue = { kind, name: clip, until: Date.now() + startup };
      item.ready = (duration, schedule) => {
        if (!duration) return;
        const dwell = clipTime(duration, minimum);
        // Only a clip that actually started can advance its sequence.
        const next = index < follow.length ? () => step(follow[index], index + 1) : undefined;
        if (schedule) {
          // Keep the load/expiry guard separate from a successful handoff.
          schedule(dwell, () => {
            const following = next?.() ?? null;
            setCue(current => current?.ready === item.ready ? following : current);
          });
          const until = Date.now() + maxClipTime;
          setCue(current => current === item ? { ...item, until } : current);
        } else {
          const until = Date.now() + dwell;
          setCue(current => current === item ? { kind, name: clip, until, next } : current);
        }
      };
      return item;
    }
    const first = step(name, 0);
    setCue(current => kind === "visit" && current ? current : first);
  }, [staged]);
  useEffect(() => {
    if (!cue || hidden) return;
    const timer = window.setTimeout(() => {
      const next = cue.next?.() ?? null;
      setCue(current => current === cue ? next : current);
    }, Math.max(0, cue.until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [cue, hidden]);
  return { cue, play, clear };
}
