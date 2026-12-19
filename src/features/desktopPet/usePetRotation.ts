import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { WorkspacePhase } from "@xizhou/plugin-api";
import { dozeDelay, isMealPreset, scheduledSlot, type Clip, type PetRules, type poolsFor } from "./petRules";
import { curated, picks } from "./petCatalog";
import { usePetCue } from "./usePetCue";
import { role } from "./companion";
import { day, sameCast, thinkingRow, workShifts } from "./dogLife";
import { performanceTrack, switchPause, type Pace } from "./spritePlayback";
import type { Sprite } from "./sprite";

const phaseSeconds = { working: 20, waitingOnApproval: 90, waitingOnUserInput: 18 };
const workCycle = 45_000;

export function usePetRotation(library: ReturnType<typeof poolsFor>, rules: PetRules, phase: WorkspacePhase,
  paused: boolean, typing: boolean, pick: (clips: Clip[]) => string, lastMeal: RefObject<string>, companion?: Sprite, customDoze = false) {
  const { pools, initial, byName, idle, calm, themed } = library;
  const friends = companion?.pack === "friends-v1";
  const scene = useRef(0);
  const shift = useRef(0);
  const workLeft = useRef(workCycle);
  const listening = rules.automatic && phase === "idle" && typing && !!pools.typing.length;
  const persistent = !rules.automatic ? undefined : listening ? pools.typing :
    phase !== "idle" && pools[phase].length ? pools[phase] : undefined;
  const approval = phase === "waitingOnApproval" && !!persistent && !!calm.length && (!companion || friends);
  const { cue, play, clear } = usePetCue(paused, !!companion?.pack);
  const [phaseName, setPhaseName] = useState("");
  const recent = useRef(new Map<WorkspacePhase, string[]>());
  const [fixed, setFixed] = useState<string>();
  const [resting, setResting] = useState("");
  const briefInitial = rules.automatic && !!calm.length && !!initial.tag && curated.has(initial.tag) && !calm.includes(initial);
  const [name, setName] = useState(briefInitial ? calm[0].name : initial.name);
  const first = useRef(true);

  // Draw once per phase entry, not on each render or when a short reaction ends.
  const drawPhase = useCallback((starting = false) => {
    if (!persistent) return;
    if (friends && phase === "working") {
      shift.current = starting ? 0 : (shift.current + 1) % workShifts.length;
      const [first, task] = workShifts[shift.current];
      if (task !== undefined) play("break", `sprite:${first}`, 1);
      setPhaseName(`sprite:${task ?? first}`);
      return;
    }
    const history = recent.current.get(phase) ?? [];
    const cast = friends && phase === "idle" ? sameCast(persistent, day[scene.current].rest) : persistent;
    const fresh = cast.filter(c => !history.includes(c.name));
    const next = pick(fresh.length ? fresh : cast);
    recent.current.set(phase, [next, ...history].slice(0, Math.min(3, persistent.length - 1)));
    if (approval) {
      const row = byName.get(next)?.row;
      setPhaseName((friends && row !== undefined ? sameCast(calm, row) : calm)[0].name);
      play("approval", next);
    } else setPhaseName(next);
  }, [persistent, phase, approval, play, pick, friends, byName, calm]);

  useLayoutEffect(() => {
    workLeft.current = workCycle;
    if (persistent || companion?.pack) clear(); else clear("approval");
    drawPhase(true);
  }, [drawPhase, clear, persistent, companion?.pack]);
  useLayoutEffect(() => { if (paused) clear(); }, [paused, clear]);
  useEffect(() => {
    if (paused || !persistent || (!approval && persistent.length < 2) || phase === "idle") return;
    if (friends && phase === "working") {
      // Short thinking/gesture pauses must not restart a whole work cycle.
      let due = Date.now() + workLeft.current;
      let timer = window.setTimeout(rotate, workLeft.current);
      function rotate() {
        clear("break");
        drawPhase();
        due = Date.now() + workCycle;
        timer = window.setTimeout(rotate, workCycle);
      }
      return () => {
        window.clearTimeout(timer);
        workLeft.current = Math.max(0, Math.min(workCycle, due - Date.now()));
      };
    }
    const timer = window.setInterval(drawPhase, phaseSeconds[phase] * 1000);
    return () => window.clearInterval(timer);
  }, [paused, persistent, approval, phase, drawPhase, friends, clear]);

  // The host reports the first three minutes. Later breaks are local and don't repeat that event.
  useEffect(() => {
    if (paused || phase !== "working" || !persistent || !pools.longRunning.length || library.customized("longRunning")) return;
    const timer = window.setInterval(() => play("break", pick(pools.longRunning)), 540_000 + Math.random()*120_000);
    return () => window.clearInterval(timer);
  }, [paused, phase, persistent, pools.longRunning, library, play, pick]);

  useEffect(() => {
    if (!companion || paused || phase !== "working") return;
    const thought = friends ? thinkingRow(byName.get(phaseName)?.row ?? role.work) : role.think;
    const timer = window.setInterval(() => play("break", `sprite:${thought}`, 1000), 18_000);
    return () => window.clearInterval(timer);
  }, [companion, paused, phase, play, friends, byName, phaseName]);

  const daily = rules.automatic && !paused && !persistent;
  useLayoutEffect(() => {
    if (!daily) return;
    let timer: number;
    function tick() {
      const now = new Date();
      const slot = scheduledSlot(rules, now, byName);
      const meal = slot && isMealPreset(slot, byName.get(slot.clip)!);
      setFixed(meal ? undefined : slot?.clip);
      if (slot && !meal) clear();
      else if (slot && phase === "idle") {
        const key = `${now.toDateString()}:${slot.from}`;
        if (key !== lastMeal.current) {
          lastMeal.current = key;
          play("meal", slot.clip, 4000);
        }
      } else if (first.current && briefInitial) play("initial", initial.name);
      first.current = false;
      if (rules.windows.length) timer = window.setTimeout(tick, 60_000 - now.getTime() % 60_000);
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [daily, rules, byName, phase, play, clear, briefInitial, initial, lastMeal]);

  const nextScene = useCallback(() => {
    scene.current = (scene.current + 1) % day.length;
    setName(`sprite:${day[scene.current].rest}`);
  }, []);
  useEffect(() => {
    if (!daily || fixed || resting) return;
    if (companion?.pack) {
      // Leave room at either end for the arrival and the next handoff. A
      // visit never restarts the ten-minute sleep timer or advances the cast.
      const visits: number[] = [];
      function schedule() {
        const { visit } = day[scene.current];
        const start = Math.floor(Math.random() * visit.length);
        visits.length = 0;
        [10_000, 35_000].forEach((after, i) => {
          const [first, ...follow] = visit[(start + i) % visit.length];
          visits.push(window.setTimeout(() => play("visit", `sprite:${first}`, 2000, ...follow.map(row => `sprite:${row}`)), after + Math.random() * 3500));
        });
      }
      schedule();
      const timer = window.setInterval(() => {
        if (friends) nextScene();
        schedule();
      }, 60_000);
      return () => { window.clearInterval(timer); visits.forEach(id => window.clearTimeout(id)); };
    }
    if (!idle.length) return;
    const timer = window.setInterval(() => {
      const next = pick(idle);
      const clip = byName.get(next)!;
      if (calm.length && clip.tag && !calm.includes(clip)) play("idle", next);
      else setName(next);
    }, rules.intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [daily, fixed, resting, idle, rules.intervalSeconds, pick, byName, calm, play, friends, nextScene, companion]);

  useEffect(() => {
    setResting("");
    if (customDoze || !daily || fixed || phase !== "idle" || !pools.doze.length) return;
    let rotate: number | undefined;
    const transitions: number[] = [];
    if (friends) {
      // Both solo yawns take 3.86s plus loading and the handoff.
      transitions.push(window.setTimeout(() => {
        clear();
        setResting(`sprite:${day[scene.current].tired}`);
      }, dozeDelay - 5000));
    } else if (companion) {
      // Finish one stretch and one yawn just before bedtime, not a full minute of yawning.
      let before = 0;
      for (const row of [role.tired, role.stretch]) {
        const track = companion.tracks[row];
        const duration = companion.pack ? performanceTrack(track, row).duration : track.duration;
        before += Math.min(6000, duration) + (companion.pack ? switchPause + 800 : 260);
        transitions.push(window.setTimeout(() => {
          if (companion.pack) clear();
          setResting(`sprite:${row}`);
        }, dozeDelay - before));
      }
    } else if (!library.customized("doze")) {
      for (const [after, tags] of [[180_000, picks.settle], [540_000, picks.tired]] as const) {
        const options = themed(tags);
        if (options.length) transitions.push(window.setTimeout(() => play("transition", pick(options)), after + Math.random()*30_000));
      }
    }
    const nap = () => setResting(pick(friends ? sameCast(pools.doze, day[scene.current].rest) : pools.doze));
    const timer = window.setTimeout(() => {
      clear();
      nap();
      if (pools.doze.length > 1) rotate = window.setInterval(() => {
        if (friends) nextScene();
        nap();
      }, 180_000);
    }, dozeDelay);
    return () => { window.clearTimeout(timer); window.clearInterval(rotate); transitions.forEach(id => window.clearTimeout(id)); };
  }, [customDoze, daily, fixed, phase, pools.doze, library, themed, play, pick, clear, companion, friends, nextScene]);

  const current = persistent ? phaseName : fixed ?? (resting || name);
  const story = cue ? cue.kind === "break" : !!resting && !pools.doze.some(c => c.name === resting);
  const pace: Pace = cue?.kind === "visit" ? "visit" : story ? "story" : "auto";
  return { active: !!persistent, sleeping: !!resting, pace, clip: byName.get(cue?.name ?? current) ?? initial, ready: cue?.ready, setName };
}
