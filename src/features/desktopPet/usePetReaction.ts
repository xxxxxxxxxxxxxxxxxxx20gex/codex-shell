import { useEffect, useState } from "react";
import { watchActivity, type WorkspaceActivity } from "../../plugins/workspaceActivity";
import type { PetState } from "./petController";
import { actions } from "./petRules";

const channelName = "xizhou.desktop-pet.activity";
export type Reaction = { kind: WorkspaceActivity | "opening" };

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
        if (typeof data === "string" && data !== "opening" && data !== "hover" && Object.prototype.hasOwnProperty.call(actions, data)) play(data as WorkspaceActivity);
      };
    }
    const stop = !channel && watchActivity(play);
    return () => {
      if (stop) stop();
      channel?.close();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [mode]);
  return reaction;
}
