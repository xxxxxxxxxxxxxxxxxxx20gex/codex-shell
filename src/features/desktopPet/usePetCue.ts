import { useCallback, useEffect, useState } from "react";
import { clipTime } from "./petRules";
import type { Gesture } from "./usePetGestures";

type CueKind = Gesture | "approval" | "break" | "meal" | "idle" | "initial" | "transition";
type Cue = { kind: CueKind; name: string; until: number; ready?: (duration: number) => void };

// A cue expires rather than queuing behind another gesture. Late image loads cannot extend its successor.
export function usePetCue(hidden: boolean) {
  const [cue, setCue] = useState<Cue | null>(null);
  const clear = useCallback((kind?: CueKind) => {
    setCue(current => !kind || current?.kind === kind ? null : current);
  }, []);
  const play = useCallback((kind: CueKind, name: string, minimum = 1800) => {
    const next: Cue = { kind, name, until: Date.now() + (kind === "click" ? 5000 : 3000) };
    next.ready = duration => {
      if (!duration) return;
      const until = Date.now() + clipTime(duration, minimum);
      setCue(current => current?.ready === next.ready ? { ...next, ready: undefined, until } : current);
    };
    setCue(next);
  }, []);
  useEffect(() => {
    if (!cue || hidden) return;
    const timer = window.setTimeout(() => setCue(current => current === cue ? null : current), Math.max(0, cue.until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [cue, hidden]);
  return { cue, play, clear };
}
