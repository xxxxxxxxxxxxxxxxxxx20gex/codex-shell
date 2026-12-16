import { useEffect, useState } from "react";
import type { Subscribe, WorkspacePhase } from "../../plugins/api";
import type { PetState } from "./petController";
import { petActivities, phases } from "./petRules";

const channelName = "xizhou.desktop-pet.activity";
export type Reaction = { kind: typeof petActivities[number] | "opening"; ready?: (duration: number) => void; sample?: number; avoid?: string; selected?: (name:string) => void };
export type Mood = { phase: WorkspacePhase; reaction: Reaction | null };

// The provider outlives both the welcome and docked players. A new player
// must not restart the opening animation or lose a just-confirmed action.
export function usePetReaction(mode: PetState["mode"] | "overlay", subscribe?: Subscribe): Mood {
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [phase, setPhase] = useState<WorkspacePhase>("idle");

  useEffect(() => {
    setPhase("idle");
    setReaction(null);
    if (mode === "off") return;
    if (mode === "floating") {
      const channel = new BroadcastChannel(channelName);
      let current: WorkspacePhase = "idle";
      channel.onmessage = ({ data }) => { if (data === "sync") channel.postMessage(current); };
      const stopPhase = subscribe?.(phases, kind => { current = kind; channel.postMessage(kind); });
      const stop = subscribe?.(petActivities, kind => channel.postMessage(kind));
      return () => { stop?.(); stopPhase?.(); channel.close(); };
    }
    let timer: number;
    let current: Reaction | null = null;
    const clear = () => { window.clearTimeout(timer); current = null; setReaction(null); };
    function changePhase(next: WorkspacePhase) {
      setPhase(next);
      if (next === "waitingOnApproval" || next === "waitingOnUserInput" || (next === "working" && current?.kind !== "messageAccepted")) clear();
    }
    const previous = new Map<Reaction["kind"], string>();
    function play(kind: Reaction["kind"]) {
      if (document.hidden) return;
      window.clearTimeout(timer);
      let started = false;
      // Even if a new event repeats, skip the previous choice in its own pool.
      const event: Reaction = {kind, sample: Math.random(), avoid: previous.get(kind), selected: name => previous.set(kind, name), ready(duration) {
        if (event !== current || !duration || started) return;
        started = true;
        window.clearTimeout(timer);
        timer = window.setTimeout(clear, Math.min(12_000, duration < 1500 ? duration * 2 : duration));
      }};
      current = event;
      setReaction(event);
      timer = window.setTimeout(clear, 3000);
    }
    play("opening");
    document.addEventListener("visibilitychange", clear);
    const channel = mode === "overlay" ? new BroadcastChannel(channelName) : null;
    if (channel) {
      channel.onmessage = ({ data }) => {
        if (phases.includes(data)) changePhase(data);
        else if (petActivities.includes(data)) play(data);
      };
      channel.postMessage("sync");
    }
    const stopPhase = subscribe?.(phases, changePhase);
    const stop = subscribe?.(petActivities, play);
    return () => {
      if (stop) stop();
      stopPhase?.();
      current = null;
      channel?.close();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [mode, subscribe]);
  return {phase, reaction};
}
