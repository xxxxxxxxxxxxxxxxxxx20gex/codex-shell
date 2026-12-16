import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkspacePhase } from "../../plugins/api";
import { scheduledClip, type Clip, type PetRules, type poolsFor } from "./petRules";

export function randomClip(clips: Clip[], current: string) {
  const others = clips.filter(clip => clip.name !== current);
  return others[Math.floor(Math.random() * others.length)]?.name ?? current;
}

const phaseSeconds = { working: 20, waitingOnApproval: 15, waitingOnUserInput: 18 };

export function usePetRotation(library: ReturnType<typeof poolsFor>, rules: PetRules, phase: WorkspacePhase, paused: boolean) {
  const { pools, initial, byName, idle } = library;
  const persistent = rules.automatic && phase !== "idle" && pools[phase].length ? pools[phase] : undefined;
  const [phaseName, setPhaseName] = useState("");
  const recent = useRef(new Map<WorkspacePhase, string[]>());
  const [slot, setSlot] = useState(() => scheduledClip(rules, new Date(), byName));
  const [resting, setResting] = useState("");
  const [name, setName] = useState(initial.name);

  // Draw once per phase entry, not on each render or when a short reaction ends.
  const drawPhase = useCallback(() => {
    if (!persistent || phase === "idle") return;
    const history = recent.current.get(phase) ?? [];
    const fresh = persistent.filter(c => !history.includes(c.name));
    const next = randomClip(fresh.length ? fresh : persistent, history[0] ?? "");
    recent.current.set(phase, [next, ...history].slice(0, Math.min(3, persistent.length - 1)));
    setPhaseName(next);
  }, [persistent, phase]);

  useLayoutEffect(drawPhase, [drawPhase]);
  useEffect(() => {
    if (paused || !persistent || persistent.length < 2 || phase === "idle") return;
    const timer = window.setInterval(drawPhase, phaseSeconds[phase] * 1000);
    return () => window.clearInterval(timer);
  }, [paused, persistent, phase, drawPhase]);

  const daily = rules.automatic && !paused && !persistent;
  useLayoutEffect(() => {
    if (!daily || !rules.windows.length) return;
    let timer: number;
    function tick() {
      const now = new Date();
      setSlot(scheduledClip(rules, now, byName));
      timer = window.setTimeout(tick, 60_000 - now.getTime() % 60_000);
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [daily, rules, byName]);

  useEffect(() => {
    if (!daily || slot || resting || !idle.length) return;
    const timer = window.setInterval(() => setName(previous => randomClip(idle, previous)), rules.intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [daily, slot, resting, idle, rules.intervalSeconds]);

  useEffect(() => {
    setResting("");
    if (!daily || slot || phase !== "idle" || !pools.doze.length) return;
    let rotate: number | undefined;
    const nap = () => setResting(previous => randomClip(pools.doze, previous));
    const timer = window.setTimeout(() => {
      nap();
      if (pools.doze.length > 1) rotate = window.setInterval(nap, 180_000);
    }, 600_000);
    return () => { window.clearTimeout(timer); window.clearInterval(rotate); };
  }, [daily, slot, phase, pools.doze]);

  const current = persistent ? phaseName : slot ?? (resting || name);
  return { active: !!persistent, clip: byName.get(current) ?? initial, setName };
}
