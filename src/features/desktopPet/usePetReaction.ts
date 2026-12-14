import { useEffect, useState } from "react";
import { watchActivity, type WorkspaceActivity } from "../../plugins/workspaceActivity";
import type { PetState } from "./petController";

const actions = {
  messageAccepted: "send",
  turnCompleted: "good",
  longRunning: "usageOver3Hours",
  threadDeleted: "delete",
  undo: "undo",
} satisfies Record<WorkspaceActivity, string>;

const channelName = "xizhou.desktop-pet.activity";
export type Reaction = { name: string };

const reserved = new Set(["turn on", ...Object.values(actions)]);
export function isIdleClip(clip: { name: string }) {
  return !reserved.has(clip.name);
}

// The provider outlives both the welcome and docked players. A new player
// must not restart the opening animation or lose a just-confirmed action.
export function usePetReaction(mode: PetState["mode"] | "overlay") {
  const [reaction, setReaction] = useState<Reaction | null>(null);

  useEffect(() => {
    if (mode === "off") return;
    if (mode === "floating") {
      const channel = new BroadcastChannel(channelName);
      const stop = watchActivity(kind => channel.postMessage(kind));
      return () => { stop(); channel.close(); };
    }
    let timer: number;
    const clear = () => setReaction(null);
    function play(name: string) {
      if (document.hidden) return;
      window.clearTimeout(timer);
      setReaction({ name });
      timer = window.setTimeout(clear, 3000);
    }
    play("turn on");
    document.addEventListener("visibilitychange", clear);
    const channel = mode === "overlay" ? new BroadcastChannel(channelName) : null;
    if (channel) {
      channel.onmessage = ({ data }) => {
        if (typeof data === "string" && Object.prototype.hasOwnProperty.call(actions, data)) play(actions[data as WorkspaceActivity]);
      };
    }
    const stop = !channel && watchActivity(kind => play(actions[kind]));
    return () => {
      if (stop) stop();
      channel?.close();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [mode]);
  return reaction;
}
