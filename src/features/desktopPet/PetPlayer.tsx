import { useRef, useState, useSyncExternalStore } from "react";
import "./DesktopPet.css";

function subscribeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

type Props = { clips: readonly string[]; onDrag?: () => void };

export function PetPlayer({ clips, onDrag }: Props) {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  if (!clips.length) return null;

  return <button className="pet-player" type="button" aria-label="切换桌宠动作" title="点击切换动作"
    onPointerDown={event => {
      dragged.current = false;
      origin.current = onDrag && event.button === 0 ? { x: event.screenX, y: event.screenY } : null;
    }}
    onPointerMove={event => {
      const from = origin.current;
      if (!from || !(event.buttons & 1) || Math.hypot(event.screenX - from.x, event.screenY - from.y) < 5) return;
      dragged.current = true;
      origin.current = null;
      onDrag?.();
    }}
    onPointerCancel={() => { origin.current = null; }} onPointerUp={() => { origin.current = null; }}
    onClick={event => {
      if (event.detail && dragged.current) return;
      setBroken(false);
      const offset = 1 + Math.floor(Math.random() * (clips.length - 1));
      setIndex(previous => (previous + offset) % clips.length);
    }}>
    {broken ? "无法播放，点击切换" : !hidden &&
      <img src={clips[index]} alt="" draggable={false} onError={() => setBroken(true)} />}
  </button>;
}
