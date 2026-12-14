import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { scheduledClip, type Clip, type PetRules } from "./petRules";
import "./DesktopPet.css";

function subscribeVisibility(notify: () => void): () => void {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

type Props = { clips: Clip[]; rules: PetRules; onDrag?: () => void };

function randomStep(count: number) {
  return 1 + Math.floor(Math.random() * (count - 1));
}

export function PetPlayer({ clips, rules, onDrag }: Props): ReactElement {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const [name, setName] = useState(() => scheduledClip(rules, new Date()) ?? rules.initial);
  const [manual, setManual] = useState(0);
  const wasScheduled = useRef(false);
  const [broken, setBroken] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const index = Math.max(0, clips.findIndex(clip => clip.name === name));

  useEffect(() => {
    if (hidden || !rules.automatic || clips.length < 2) return;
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
        const step = randomStep(clips.length);
        setName(previous => clips[(clips.findIndex(c => c.name === previous) + step) % clips.length].name);
        next = time + interval;
      }
      wasScheduled.current = !!slot;
      const boundary = 60_000 - time % 60_000;
      const delay = slot ? (manual > time ? manual - time : boundary) : next - time;
      timer = window.setTimeout(tick, Math.min(boundary, delay));
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [clips, hidden, manual, rules]);

  useEffect(() => { setBroken(false); }, [name]);

  function endPointer() {
    origin.current = null;
  }

  return <button className="pet-player" type="button" aria-label="切换桌宠动作" title="点击切换动作"
    onPointerDown={onDrag && (event => {
      dragged.current = false;
      origin.current = event.button === 0 ? { x: event.screenX, y: event.screenY } : null;
    })}
    onPointerMove={onDrag && (event => {
      const from = origin.current;
      if (!from || !(event.buttons & 1) || Math.hypot(event.screenX - from.x, event.screenY - from.y) < 5) return;
      dragged.current = true;
      endPointer();
      onDrag();
    })}
    onPointerCancel={onDrag && endPointer} onPointerUp={onDrag && endPointer}
    onClick={event => {
      if (event.detail && dragged.current) return;
      setBroken(false);
      setName(clips[(index + randomStep(clips.length)) % clips.length].name);
      setManual(Date.now() + 5000);
    }}>
    {broken && "无法播放，点击切换"}
    {!broken && !hidden && <img src={clips[index].src} alt="" draggable={false} onError={() => setBroken(true)} />}
  </button>;
}
