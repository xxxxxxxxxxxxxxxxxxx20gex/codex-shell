import { useCallback, useEffect, useState } from "react";
import { clipTime } from "./petRules";
import type { Gesture } from "./usePetGestures";

type CueKind = Gesture | "approval" | "break" | "meal" | "idle" | "visit" | "initial" | "transition";
type Cue = { kind: CueKind; name: string; until: number; ready?: (duration: number) => void; next?: () => Cue };

// A cue expires rather than queuing behind another gesture. Late image loads cannot extend its successor.
export function usePetCue(hidden: boolean) {
  const [cue, setCue] = useState<Cue | null>(null);
  const clear = useCallback((kind?: CueKind) => {
    setCue(current => !kind || current?.kind === kind ? null : current);
  }, []);
  const play = useCallback((kind: CueKind, name: string, minimum = 1800, ...follow: string[]) => {
    function step(clip: string, index: number): Cue {
      const item: Cue = { kind, name: clip, until: Date.now() + (kind === "click" ? 5000 : 3000) };
      item.ready = duration => {
        if (!duration) return;
        const until = Date.now() + clipTime(duration, minimum);
        // Only a clip that actually started can advance its sequence.
        const next = index < follow.length ? () => step(follow[index], index + 1) : undefined;
        setCue(current => current?.ready === item.ready ? { kind, name: clip, until, next } : current);
      };
      return item;
    }
    const first = step(name, 0);
    setCue(current => kind === "visit" && current ? current : first);
  }, []);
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
