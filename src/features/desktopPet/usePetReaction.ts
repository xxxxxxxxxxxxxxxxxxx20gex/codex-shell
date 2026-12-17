import { useEffect, useState } from "react";
import type { Subscribe, WorkspacePhase } from "../../plugins/api";
import type { PetState } from "./petController";
import { clipTime, petActivities, phases } from "./petRules";

const channelName = "xizhou.desktop-pet.activity";
const signals = [...petActivities, "typingStarted", "typingStopped"] as const;
export type Reaction = { kind: typeof petActivities[number] | "opening"; accent?: "celebrate" | "comfort"; ready?: (duration: number) => void; sample?: number; avoid?: string; selected?: (name:string) => void };
export type Mood = { phase: WorkspacePhase; reaction: Reaction | null; typing?: boolean };

// The provider outlives both the welcome and docked players. A new player
// must not restart the opening animation or lose a just-confirmed action.
export function usePetReaction(mode: PetState["mode"] | "overlay", subscribe?: Subscribe): Mood {
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [phase, setPhase] = useState<WorkspacePhase>("idle");
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    setPhase("idle");
    setReaction(null);
    setTyping(false);
    if (mode === "off") return;
    if (mode === "floating") {
      const channel = new BroadcastChannel(channelName);
      let current: WorkspacePhase = "idle";
      let editing = false;
      channel.onmessage = ({ data }) => {
        if (data !== "sync") return;
        channel.postMessage(current);
        if (editing) channel.postMessage("typingStarted");
      };
      const stopPhase = subscribe?.(phases, kind => { current = kind; channel.postMessage(kind); });
      const stop = subscribe?.(signals, kind => {
        if (kind === "typingStarted" || kind === "typingStopped") editing = kind === "typingStarted";
        channel.postMessage(kind);
      });
      return () => { stop?.(); stopPhase?.(); channel.close(); };
    }
    let timer: number;
    let current: Reaction | null = null;
    let stage: WorkspacePhase = "idle";
    let streak = 0;
    const clear = () => { window.clearTimeout(timer); current = null; setReaction(null); };
    function changePhase(next: WorkspacePhase) {
      stage = next;
      setPhase(next);
      if (next === "waitingOnApproval" || next === "waitingOnUserInput" || (next === "working" && current?.kind !== "messageAccepted")) clear();
    }
    const previous = new Map<Reaction["kind"], string>();
    let lastChosen: string | undefined;
    function signal(kind: typeof signals[number]) {
      if (kind === "typingStarted" || kind === "typingStopped") {
        setTyping(kind === "typingStarted");
        return;
      }
      if (kind === "turnCompleted") streak = Math.max(0, streak) + 1;
      else if (kind === "turnFailed") streak = Math.min(0, streak) - 1;
      else if (kind === "turnInterrupted" || kind === "newConversation") streak = 0;
      if ((stage === "waitingOnApproval" || current?.kind === "turnFailed") &&
        (kind === "undo" || kind === "threadArchived" || kind === "threadDeleted" || kind === "longRunning")) return;
      play(kind);
    }
    function play(kind: Reaction["kind"]) {
      if (document.hidden) return;
      window.clearTimeout(timer);
      let started = false;
      // Even if a new event repeats, skip the previous choice in its own pool.
      const event: Reaction = {kind, sample: Math.random(), avoid: previous.get(kind) ?? lastChosen, selected: name => {
        previous.set(kind, name);
        lastChosen = name;
      }, ready(duration) {
        if (event !== current || !duration || started) return;
        started = true;
        window.clearTimeout(timer);
        timer = window.setTimeout(clear, clipTime(duration));
      }};
      if (kind === "turnCompleted" && streak % 3 === 0) event.accent = "celebrate";
      if (kind === "turnFailed" && streak < -1) event.accent = "comfort";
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
        else if (signals.includes(data)) signal(data);
      };
      channel.postMessage("sync");
    }
    const stopPhase = subscribe?.(phases, changePhase);
    const stop = subscribe?.(signals, signal);
    return () => {
      if (stop) stop();
      stopPhase?.();
      current = null;
      channel?.close();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [mode, subscribe]);
  return {phase, reaction, typing};
}
