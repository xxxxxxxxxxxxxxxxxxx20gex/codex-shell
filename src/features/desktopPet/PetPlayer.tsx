import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { actionKeys, scheduledClip, type Clip, type PetRules } from "./petRules";
import type { Reaction } from "./usePetReaction";
import "./DesktopPet.css";

function subscribeVisibility(notify: () => void): () => void {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

type Props = { clips: Clip[]; rules: PetRules; reaction?: Reaction | null; onDrag?: () => void; docked?: boolean };

function randomClip(clips: Clip[], current: string) {
  const others = clips.filter(clip => clip.name !== current);
  return others[Math.floor(Math.random() * others.length)]?.name ?? current;
}

export function PetPlayer({ clips, rules, reaction, onDrag, docked }: Props): ReactElement {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const [name, setName] = useState(() => scheduledClip(rules, new Date()) ?? rules.initial);
  const [manual, setManual] = useState(0);
  const wasScheduled = useRef(false);
  const [dismissed, setDismissed] = useState<Reaction | null>();
  const [hover, setHover] = useState(false);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [broken, setBroken] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const action = rules.automatic && reaction && reaction !== dismissed ? clips.find(c => c.name === rules.bindings[reaction.kind]) : undefined;
  const jump = hover && rules.automatic ? clips.find(c => c.name === rules.bindings.hover) : undefined;
  const visible = action ?? jump ?? clips.find(c => c.name === name) ?? clips[0];

  useEffect(() => {
    if (hidden || !rules.automatic || clips.length < 2) return;
    if (action) {
      setName(rules.initial);
      setManual(0);
      return;
    }
    const reserved = new Set(actionKeys.filter(key => key !== "hover").map(key => rules.bindings[key]));
    const idle = clips.filter(clip => !reserved.has(clip.name));
    let timer: number;
    const interval = rules.intervalSeconds * 1000;
    let next = Date.now() + interval;
    function tick() {
      const now = new Date();
      const slot = scheduledClip(rules, now);
      const time = now.getTime();
      if (slot) {
        if (manual <= time) setName(slot);
      } else if (wasScheduled.current || time >= next) {
        if (wasScheduled.current || !idle.length) setName(rules.initial);
        else setName(previous => randomClip(idle, previous));
        next = time + interval;
      }
      wasScheduled.current = !!slot;
      const boundary = 60_000 - time % 60_000;
      const delay = slot ? (manual > time ? manual - time : boundary) : next - time;
      timer = window.setTimeout(tick, Math.min(boundary, delay));
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [action, clips, hidden, manual, rules]);

  useEffect(() => { setBroken(false); }, [visible]);
  useEffect(() => {
    if (hidden || action) cancelHover();
    return () => window.clearTimeout(hoverTimer.current);
  }, [action, hidden]);

  function cancelHover() {
    window.clearTimeout(hoverTimer.current);
    setHover(false);
  }

  function endPointer() {
    origin.current = null;
  }

  return <button className={docked ? "pet-player pet-docked" : "pet-player"} type="button" aria-label="切换桌宠动作" title="点击切换动作"
    onPointerEnter={event => {
      if (!rules.automatic || event.pointerType === "touch" || event.buttons || action) return;
      hoverTimer.current = window.setTimeout(() => setHover(true), 250);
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
      setName(randomClip(clips, visible.name));
      setManual(Date.now() + 5000);
    }}>
    {broken && "无法播放，点击切换"}
    {!broken && !hidden && <img src={visible.src} alt="" draggable={false} onError={() => setBroken(true)} />}
  </button>;
}
