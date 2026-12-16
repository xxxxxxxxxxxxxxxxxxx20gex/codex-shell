import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { clipTime, poolsFor, type Clip, type PetRules } from "./petRules";
import { PetImage } from "./PetImage";
import type { WorkspacePhase } from "../../plugins/api";
import type { Reaction } from "./usePetReaction";
import { randomClip, usePetRotation } from "./usePetRotation";
import "./DesktopPet.css";

function subscribeVisibility(notify: () => void): () => void {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

type Props = { clips: Clip[]; rules: PetRules; phase?: WorkspacePhase; reaction?: Reaction | null; onDrag?: () => void | Promise<void>; docked?: boolean };
type Interaction = {
  kind: "click" | "repeatedClick" | "hover" | "drag";
  name: string;
  until: number;
  ready?: (duration: number) => void;
  dragging?: Promise<void>;
};

export function PetPlayer({ clips, rules, phase = "idle", reaction, onDrag, docked }: Props): ReactElement {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const library = useMemo(() => poolsFor(clips, rules), [clips, rules]);
  const { pools, manual: choices, byName } = library;
  const [interaction, setInteraction] = useState<Interaction | null>(null);
  const lastClick = useRef(0);
  const [dismissed, setDismissed] = useState<Reaction | null>();
  const hoverTimer = useRef<number | undefined>(undefined);
  const [broken, setBroken] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const event = rules.automatic && reaction && reaction !== dismissed ? reaction : null;
  const pool = event ? pools[event.kind] : [];
  const options = pool.length > 1 ? pool.filter(c => c.name !== event?.avoid) : pool;
  const action = options[Math.floor((event?.sample ?? 0) * options.length)];
  const rotation = usePetRotation(library, rules, phase, hidden || !!action || !!interaction);
  const visible = action ?? (interaction && byName.get(interaction.name)) ?? rotation.clip;

  useEffect(() => { if (action) event?.selected?.(action.name); }, [action, event]);
  useEffect(() => { setBroken(false); }, [visible]);
  useEffect(() => { setInteraction(null); }, [phase]);
  useEffect(() => {
    if (action) setInteraction(null);
    if (hidden) cancelHover();
    return () => window.clearTimeout(hoverTimer.current);
  }, [action, hidden, phase]);
  useEffect(() => {
    if (!interaction || hidden || interaction.dragging) return;
    const timer = window.setTimeout(() => setInteraction(null), Math.max(0, interaction.until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [interaction, hidden]);

  function interact(kind: Interaction["kind"], candidates: Clip[], dragging?: Promise<void>) {
    if (!candidates.length) return;
    const name = randomClip(candidates, visible.name);
    if (!rules.automatic) { rotation.setName(name); return; }
    const next: Interaction = { kind, name, dragging, until: Date.now() + (kind === "click" ? 5000 : 3000) };
    if (kind !== "click") {
      next.ready = duration => {
        const until = Date.now() + clipTime(duration, 2000);
        setInteraction(current => current && current.ready === next.ready ? { ...current, ready: undefined, until } : current);
      };
    }
    setInteraction(next);
    if (dragging) void dragging.then(() => {
      setInteraction(current => current?.dragging === dragging ? { ...current, dragging: undefined } : current);
    });
  }

  function cancelHover() {
    window.clearTimeout(hoverTimer.current);
    setInteraction(current => current?.kind === "hover" ? null : current);
  }

  function endPointer() {
    origin.current = null;
  }

  return <button className={docked ? "pet-player pet-docked" : "pet-player"} type="button" aria-label="切换桌宠动作" title="点击切换动作"
    onPointerEnter={event => {
      if (!rules.automatic || event.pointerType === "touch" || event.buttons || action || rotation.active || interaction) return;
      hoverTimer.current = window.setTimeout(() => interact("hover", pools.hover), 250);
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
      const moving = onDrag();
      if (rules.automatic && !action) interact("drag", pools.drag, moving || undefined);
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
      if (repeat) interact("repeatedClick", pools.repeatedClick);
      else interact("click", choices);
    }}>
    {broken && "无法播放，点击切换"}
    {!broken && !hidden && <PetImage clip={visible} onBroken={() => setBroken(true)} onReady={action ? event?.ready : interaction?.ready} />}
  </button>;
}
