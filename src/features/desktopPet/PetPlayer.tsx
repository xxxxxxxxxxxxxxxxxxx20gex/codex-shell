import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { poolsFor, scheduledClip, type Clip, type PetRules } from "./petRules";
import { PetImage } from "./PetImage";
import type { WorkspacePhase } from "../../plugins/api";
import type { Reaction } from "./usePetReaction";
import "./DesktopPet.css";

function subscribeVisibility(notify: () => void): () => void {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

type Props = { clips: Clip[]; rules: PetRules; phase?: WorkspacePhase; reaction?: Reaction | null; onDrag?: () => void; docked?: boolean };

function randomClip(clips: Clip[], current: string) {
  const others = clips.filter(clip => clip.name !== current);
  return others[Math.floor(Math.random() * others.length)]?.name ?? current;
}

export function PetPlayer({ clips, rules, phase = "idle", reaction, onDrag, docked }: Props): ReactElement {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const { pools, manual: choices, idle, initial, byName } = useMemo(() => poolsFor(clips,rules), [clips,rules]);
  const [name, setName] = useState(() => scheduledClip(rules, new Date(), byName) ?? initial.name);
  const [manual, setManual] = useState(0);
  const [scheduled, setScheduled] = useState(false);
  const [resting, setResting] = useState("");
  const [phaseName, setPhaseName] = useState("");
  const [dragName, setDragName] = useState("");
  const lastClick = useRef(0);
  const [dismissed, setDismissed] = useState<Reaction | null>();
  const [hover, setHover] = useState("");
  const hoverTimer = useRef<number | undefined>(undefined);
  const [broken, setBroken] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const event = rules.automatic && reaction && reaction !== dismissed ? reaction : null;
  const pool = event ? pools[event.kind] : [];
  const options = pool.length > 1 ? pool.filter(c => c.name !== event?.avoid) : pool;
  const action = options[Math.floor((event?.sample ?? 0) * options.length)];
  const persistent = rules.automatic && phase !== "idle" && pools[phase].length ? pools[phase] : undefined;
  const jump = rules.automatic && !persistent ? byName.get(hover) : undefined;
  const active = persistent && !manual ? persistent.find(c => c.name === phaseName) ?? persistent[0] : undefined;
  const nap = resting && !manual && !scheduled ? byName.get(resting) : undefined;
  const visible = action ?? byName.get(dragName) ?? active ?? jump ?? nap ?? byName.get(name) ?? initial;

  useEffect(() => { if (action) event?.selected?.(action.name); }, [action,event]);
  useEffect(() => { setManual(0); setDragName(""); }, [phase]);
  useEffect(() => {
    if (!manual || hidden) return;
    const timer = window.setTimeout(() => setManual(0), Math.max(0,manual-Date.now()));
    return () => window.clearTimeout(timer);
  },[manual,hidden]);
  useEffect(() => {
    if (!dragName) return;
    const timer = window.setTimeout(() => setDragName(""), 1800);
    return () => window.clearTimeout(timer);
  }, [dragName]);
  useEffect(() => {
    setResting("");
    if (!rules.automatic || hidden || action || manual) return;
    if (persistent) {
      if (persistent.length < 2) return;
      const timer = window.setInterval(() => setPhaseName(prev => randomClip(persistent,
        persistent.some(c => c.name === prev) ? prev : persistent[0].name)), Math.max(15,rules.intervalSeconds)*1000);
      return () => window.clearInterval(timer);
    }
    if (phase !== "idle" || !pools.doze.length) return;
    const timer = window.setTimeout(() => setResting(randomClip(pools.doze,"")),600_000);
    return () => window.clearTimeout(timer);
  }, [action,hidden,manual,persistent,phase,pools.doze,rules]);

  useEffect(() => {
    if (hidden || !rules.automatic || clips.length < 2) return;
    if (action) {
      setName(initial.name);
      setManual(0);
      setDragName("");
      return;
    }
    if (persistent) return;
    let timer: number;
    const interval = rules.intervalSeconds * 1000;
    let next = Date.now() + interval;
    function tick() {
      const now = new Date();
      const slot = scheduledClip(rules, now, byName);
      const time = now.getTime();
      if (slot) {
        if (manual <= time) setName(slot);
      } else if (scheduled || time >= next) {
        if (scheduled || !idle.length) setName(initial.name);
        else setName(previous => randomClip(idle, previous));
        next = time + interval;
      }
      setScheduled(!!slot);
      const boundary = 60_000 - time % 60_000;
      const delay = slot ? (manual > time ? manual - time : boundary) : next - time;
      timer = window.setTimeout(tick, Math.min(boundary, delay));
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [action, clips, hidden, manual, rules, initial, idle, byName, persistent, scheduled]);

  useEffect(() => { setBroken(false); }, [visible]);
  useEffect(() => {
    if (hidden || action || persistent) cancelHover();
    return () => window.clearTimeout(hoverTimer.current);
  }, [action, hidden, persistent]);

  function cancelHover() {
    window.clearTimeout(hoverTimer.current);
    setHover("");
  }

  function endPointer() {
    origin.current = null;
  }

  return <button className={docked ? "pet-player pet-docked" : "pet-player"} type="button" aria-label="切换桌宠动作" title="点击切换动作"
    onPointerEnter={event => {
      if (!rules.automatic || event.pointerType === "touch" || event.buttons || action || persistent) return;
      hoverTimer.current = window.setTimeout(() => setHover(randomClip(pools.hover, "")), 250);
    }}
    onPointerLeave={cancelHover}
    onPointerDown={onDrag && (event => {
      dragged.current = false;
      origin.current = event.button === 0 ? { x: event.screenX, y: event.screenY } : null;
    })}
    onPointerMove={onDrag && (event => {
      const from = origin.current;
      if (!from || !(event.buttons & 1) || Math.hypot(event.screenX - from.x, event.screenY - from.y) < 5) return;
      dragged.current = true;
      if (rules.automatic && !action) setDragName(randomClip(pools.drag, ""));
      cancelHover();
      endPointer();
      onDrag();
    })}
    onPointerCancel={onDrag && endPointer} onPointerUp={onDrag && endPointer}
    onClick={event => {
      if (event.detail && dragged.current) return;
      cancelHover();
      setDismissed(reaction);
      setBroken(false);
      const now = Date.now();
      const repeat = rules.automatic && now - lastClick.current < 500 && pools.repeatedClick.some(c => c !== visible);
      lastClick.current = now;
      setName(randomClip(repeat ? pools.repeatedClick : choices, visible.name));
      setDragName("");
      setManual(Date.now() + 5000);
    }}>
    {broken && "无法播放，点击切换"}
    {!broken && !hidden && <PetImage clip={visible} onBroken={() => setBroken(true)} onReady={action ? event?.ready : undefined} />}
  </button>;
}
