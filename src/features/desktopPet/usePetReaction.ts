import { useEffect, useRef, useState } from "react";
import type { Subscribe, WorkspacePhase } from "@xizhou/plugin-api";
import type { PetState } from "./petController";
import { clipTime, maxClipTime, petActivities, phases } from "./petRules";
import { stagedStartLimit, type ScheduleEnd } from "./spritePlayback";

const channelName = "xizhou.desktop-pet.activity";
const signals = [...petActivities, "typingStarted", "typingStopped", "considering", "producing"] as const;
export type Reaction = {
  kind: typeof petActivities[number] | "opening";
  accent?: "celebrate" | "comfort";
  ready?: (duration: number, minimum?: number, schedule?: ScheduleEnd) => void;
  sample?: number;
  avoid?: string;
  selected?: (name: string, staged: boolean) => void;
};
export type Mood = { phase: WorkspacePhase; reaction: Reaction | null; typing?: boolean; thinking?: boolean };

// The provider outlives both the welcome and docked players. A new player
// must not restart the opening animation or lose a just-confirmed action.
export function usePetReaction(mode: PetState["mode"] | "overlay", subscribe?: Subscribe, ready = true): Mood {
  const opening = useRef<(() => void) | null>(null);
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [phase, setPhase] = useState<WorkspacePhase>("idle");
  const [typing, setTyping] = useState(false);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    setPhase("idle");
    setReaction(null);
    setTyping(false);
    setThinking(false);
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
    let ponder: number;
    let current: Reaction | null = null;
    let stage: WorkspacePhase = "idle";
    let streak = 0;
    const clear = () => { window.clearTimeout(timer); current = null; setReaction(null); };
    function stopThinking() {
      window.clearTimeout(ponder);
      setThinking(false);
    }
    function changePhase(next: WorkspacePhase) {
      if (next !== "idle") opening.current = null;
      stopThinking();
      stage = next;
      setPhase(next);
      if (next === "waitingOnApproval" || next === "waitingOnUserInput" || (next === "working" && current?.kind !== "messageAccepted")) clear();
    }
    const previous = new Map<Reaction["kind"], string>();
    let lastChosen: string | undefined;
    function signal(kind: typeof signals[number]) {
      if (kind === "considering" || kind === "producing") {
        window.clearTimeout(ponder);
        const active = kind === "considering" && stage === "working" && !document.hidden;
        setThinking(active);
        if (active) ponder = window.setTimeout(() => setThinking(false), 3600);
        return;
      }
      if (kind === "typingStarted" || kind === "typingStopped") {
        setTyping(kind === "typingStarted");
        return;
      }
      if (kind === "turnCompleted") streak = Math.max(0, streak) + 1;
      else if (kind === "turnFailed") streak = Math.min(0, streak) - 1;
      else if (kind === "turnInterrupted" || kind === "newConversation") streak = 0;
      if ((stage === "waitingOnApproval" || stage === "waitingOnUserInput" || current?.kind === "turnFailed") &&
        (kind === "undo" || kind === "threadArchived" || kind === "threadDeleted" || kind === "longRunning")) return;
      play(kind);
    }
    function play(kind: Reaction["kind"]) {
      opening.current = null;
      if (document.hidden) return;
      window.clearTimeout(timer);
      let started = false;
      const expires = Date.now() + stagedStartLimit;
      // Even if a new event repeats, skip the previous choice in its own pool.
      const event: Reaction = {kind, sample: Math.random(), avoid: previous.get(kind) ?? lastChosen, selected(name, staged) {
        if (current !== event) return;
        previous.set(kind, name);
        lastChosen = name;
        if (staged && !started) {
          window.clearTimeout(timer);
          timer = window.setTimeout(clear, Math.max(0, expires - Date.now()));
        }
      }, ready(duration, minimum, schedule) {
        if (event !== current || !duration || started) return;
        started = true;
        window.clearTimeout(timer);
        const dwell = clipTime(duration, minimum);
        schedule?.(dwell, () => { if (current === event) clear(); });
        // The event owner can outlive a docked player or a closed window.
        timer = window.setTimeout(clear, schedule ? Math.min(maxClipTime, dwell + 1500) : dwell);
      }};
      if (kind === "turnCompleted" && streak % 3 === 0) event.accent = "celebrate";
      if (kind === "turnFailed" && streak < -1) event.accent = "comfort";
      current = event;
      setReaction(event);
      timer = window.setTimeout(clear, 3000);
    }
    // Subscribe immediately; work arriving before the artwork wins over a late greeting.
    opening.current = () => play("opening");
    function reset() { clear(); stopThinking(); }
    document.addEventListener("visibilitychange", reset);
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
      opening.current = null;
      if (stop) stop();
      stopPhase?.();
      current = null;
      channel?.close();
      window.clearTimeout(timer);
      window.clearTimeout(ponder);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [mode, subscribe]);
  useEffect(() => { if (ready) opening.current?.(); }, [ready, mode, subscribe]);
  return {phase, reaction, typing, thinking};
}
