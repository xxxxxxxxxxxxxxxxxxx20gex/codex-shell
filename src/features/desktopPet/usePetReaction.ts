import { useEffect, useState } from "react";
import type { Subscribe } from "../../plugins/api";
import type { PetState } from "./petController";
import { petActivities } from "./petRules";

const channelName = "xizhou.desktop-pet.activity";
export type Reaction = { kind: typeof petActivities[number] | "opening" };

// The provider outlives both the welcome and docked players. A new player
// must not restart the opening animation or lose a just-confirmed action.
export function usePetReaction(mode: PetState["mode"] | "overlay", subscribe?: Subscribe) {
  const [reaction, setReaction] = useState<Reaction | null>(null);

  useEffect(() => {
    if (mode === "off") return;
    if (mode === "floating") {
      const channel = new BroadcastChannel(channelName);
      const stop = subscribe?.(petActivities, kind => channel.postMessage(kind));
      return () => { stop?.(); channel.close(); };
    }
    let timer: number;
    const clear = () => setReaction(null);
    function play(kind: Reaction["kind"]) {
      if (document.hidden) return;
      window.clearTimeout(timer);
      setReaction({ kind });
      timer = window.setTimeout(clear, 3000);
    }
    play("opening");
    document.addEventListener("visibilitychange", clear);
    const channel = mode === "overlay" ? new BroadcastChannel(channelName) : null;
    if (channel) {
      channel.onmessage = ({ data }) => {
        if (petActivities.includes(data)) play(data);
      };
    }
    const stop = subscribe?.(petActivities, play);
    return () => {
      if (stop) stop();
      channel?.close();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [mode, subscribe]);
  return reaction;
}
