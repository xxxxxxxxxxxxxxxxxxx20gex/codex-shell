import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type Ref, type RefObject } from "react";
import { poolsFor, type Clip, type PetRules } from "./petRules";
import { picks } from "./petCatalog";
import { PetImage } from "./PetImage";
import { SpriteFrame } from "./SpriteFrame";
import { sleepPack, sleepRow, spritePack, type Sprite } from "./sprite";
import type { WorkspacePhase } from "../../plugins/api";
import type { Reaction } from "./usePetReaction";
import { usePetRotation } from "./usePetRotation";
import { usePetCue } from "./usePetCue";
import { usePetGestures, type Gesture } from "./usePetGestures";
import "./DesktopPet.css";

function subscribeVisibility(notify: () => void): () => void {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

export type PetControls = {
  current: string;
  pinned: boolean | null;
  canChange: boolean;
  change: () => void;
  pin: (name: string | null) => void;
};

type Props = { clips: Clip[]; rules: PetRules; phase?: WorkspacePhase; typing?: boolean; reaction?: Reaction | null; onDrag?: () => void; docked?: boolean; lastMeal?: RefObject<string>; ref?: Ref<PetControls> };

export function PetPlayer({ sprite, phase = "idle", typing = false, reaction, onDrag, docked, lastMeal, ref, ...gif }: Props & { sprite?: Sprite }): ReactElement {
  const { clips, rules } = sprite ? (sprite.tracks[sleepRow] ? sleepPack : spritePack) : gif;
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const library = useMemo(() => poolsFor(clips, rules), [clips, rules]);
  const { pools, manual, byName, themed, customized } = library;
  const { cue, play, clear } = usePetCue(hidden);
  const [dismissed, setDismissed] = useState<Reaction | null>();
  const [broken, setBroken] = useState(false);
  const [locked, setLocked] = useState<string | null>(null);
  const pinned = locked === null ? undefined : byName.get(locked);
  const automatic = rules.automatic && !pinned;
  const recent = useRef<string[]>([]);
  const pick = useCallback((choices: Clip[]) => {
    const history = recent.current.slice(0, Math.max(0, choices.length - 1));
    const fresh = choices.filter(c => !history.includes(c.name));
    return fresh[Math.floor(Math.random() * fresh.length)].name;
  }, []);
  const event = automatic && reaction && reaction !== dismissed ? reaction : null;
  const action = useMemo(() => {
    if (!event) return;
    const special = event.accent && !customized(event.kind) ? themed(picks[event.accent]) : [];
    const pool = special.length ? special : pools[event.kind];
    const options = pool.length > 1 ? pool.filter(c => c.name !== event.avoid) : pool;
    return options[Math.floor((event.sample ?? 0) * options.length)];
  }, [event, pools, themed, customized]);
  const localMeal = useRef("");
  const rotation = usePetRotation(library, rules, phase, hidden || !!pinned || !!action || !!cue, typing, pick, lastMeal ?? localMeal);
  const visible = pinned ?? action ?? (cue && byName.get(cue.name)) ?? rotation.clip;

  useLayoutEffect(() => {
    recent.current = [visible.name, ...recent.current.filter(id => id !== visible.name)].slice(0, 3);
  }, [visible]);
  useEffect(() => { if (action) event?.selected?.(action.name); }, [action, event]);
  useEffect(() => { setBroken(false); }, [visible]);
  useLayoutEffect(() => { clear(); }, [phase, clear]);
  useLayoutEffect(() => { if (action) clear(); else if (hidden || typing) clear("hover"); }, [action, hidden, typing, clear]);

  const canHover = !action && !rotation.active && !rotation.sleeping && !cue;
  function respond(kind: Gesture) {
    if (hidden || (kind === "hover" && !canHover)) return false;
    if (kind !== "click" && action && (event?.kind === "turnFailed" || kind === "drag")) return false;
    if (kind === "click") setBroken(false);
    if (!automatic) {
      if (pinned) setLocked(pick(manual)); else rotation.setName(pick(manual));
      return true;
    }
    let choices: Clip[];
    if ((kind === "hold" || kind === "stroke") && !pools[kind].length) return false;
    if (rotation.sleeping && kind !== "drag") choices = pools.wake.length ? pools.wake : [library.initial];
    else if (kind === "click") {
      const taps = sprite ? [...pools.stroke, ...pools.repeatedClick] : themed(picks.tap);
      choices = taps.some(c => c !== visible) ? taps : manual;
    } else if (kind === "puzzled") {
      choices = customized("repeatedClick") ? pools.repeatedClick : themed(picks.puzzled);
    } else choices = pools[kind];
    if (!choices.length || (kind === "repeatedClick" && choices.every(c => c === visible))) return false;
    setDismissed(reaction);
    play(kind, pick(choices), 2000);
    return true;
  }
  useImperativeHandle(ref, () => ({
    current: visible.name,
    pinned: rules.automatic && (!broken || pinned) ? !!pinned : null,
    canChange: broken || manual.some(clip => clip !== visible),
    change: () => respond("click"),
    pin(name) {
      if (!rules.automatic || (name !== null && !byName.has(name))) return;
      clear();
      setDismissed(reaction);
      setLocked(name);
    },
  }));
  const gestures = usePetGestures(automatic, hidden, canHover, respond, () => clear("hover"), onDrag);
  const ready = action ? event?.ready : cue ? cue.ready : rotation.ready;
  return <button className={docked ? "pet-player pet-docked" : "pet-player"} type="button" aria-label="切换桌宠动作"
    aria-haspopup={onDrag ? "menu" : undefined} aria-keyshortcuts={onDrag ? "Shift+F10" : undefined}
    title={onDrag ? undefined : rules.automatic ? "点击、长按或来回抚摸" : "点击切换动作"} {...gestures}>
    {broken && "无法播放，点击切换"}
    {!broken && !hidden && (sprite && visible.row !== undefined
      ? <SpriteFrame sprite={sprite} row={visible.row} onReady={ready} />
      : <PetImage clip={visible} onBroken={() => setBroken(true)} onReady={ready} />)}
  </button>;
}
