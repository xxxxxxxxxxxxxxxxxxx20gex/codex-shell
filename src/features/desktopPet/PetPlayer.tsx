import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type Ref, type RefObject } from "react";
import { poolsFor, type Clip, type PetRules } from "./petRules";
import { picks } from "./petCatalog";
import { PetImage } from "./PetImage";
import { SpriteFrame } from "./SpriteFrame";
import { companionPack, whitePack, type Sprite } from "./sprite";
import { dog, pageFor } from "./dogAtlas";
import { friendsGesture, sameCast, spriteLibrary, thinkingRow } from "./dogLife";
import { role, roleCount } from "./companion";
import type { Pace, ScheduleEnd } from "./spritePlayback";
import type { Mood, Reaction } from "./usePetReaction";
import { usePetRotation } from "./usePetRotation";
import { usePetCue } from "./usePetCue";
import { usePetGestures, type Gesture } from "./usePetGestures";
import { useWorkflow } from "./workshop/useWorkflow";
import { Performance } from "./workshop/Performance";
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

type Props = Partial<Mood> & { clips: Clip[]; rules: PetRules; onDrag?: () => void; docked?: boolean; lastMeal?: RefObject<string>; ref?: Ref<PetControls> };

// Keep playing the current scene while a transient typing/thinking signal settles.
function useSteadyActivity(phase: Mood["phase"] | undefined, active: boolean) {
  const [shown, setShown] = useState<{ phase: Mood["phase"]; until: number }>();
  useEffect(() => {
    if (!phase || (shown && shown.phase !== phase)) { setShown(undefined); return; }
    if (active === !!shown) return;
    if (shown && Date.now() >= shown.until) { setShown(undefined); return; }
    const timer = window.setTimeout(() => {
      setShown(active ? { phase, until: Date.now() + 1800 } : undefined);
    }, shown ? Math.max(0, shown.until - Date.now()) : 520);
    return () => window.clearTimeout(timer);
  }, [active, phase, shown]);
  return !!shown && shown.phase === phase;
}

export function PetPlayer({ sprite, phase = "idle", typing = false, thinking, reaction, onDrag, docked, lastMeal, ref, ...gif }: Props & { sprite?: Sprite }): ReactElement {
  const companion = sprite?.tracks.length === roleCount ? sprite : undefined;
  const friends = companion?.pack === "friends-v1";
  const linked = !!companion?.pack;
  const { clips, rules } = sprite ? spriteLibrary(sprite.tracks.length, sprite.pack) : gif;
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden);
  const library = useMemo(() => poolsFor(clips, rules), [clips, rules]);
  const { pools, manual, byName, themed, customized } = library;
  const { cue, play, clear } = usePetCue(hidden, linked);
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
  const workflow = useWorkflow(gif.clips, !hidden && !pinned, { phase, reaction: reaction ?? null, typing, thinking }, sprite);
  const event = automatic && reaction && reaction !== dismissed && reaction !== workflow.consumed ? reaction : null;
  const action = useMemo(() => {
    if (!event) return;
    const special = event.accent && (friends || !customized(event.kind)) ? themed(picks[event.accent]) : [];
    const pool = special.length ? special : pools[event.kind];
    const options = pool.length > 1 ? pool.filter(c => c.name !== event.avoid) : pool;
    return options[Math.floor((event.sample ?? 0) * options.length)];
  }, [event, pools, themed, customized, friends]);
  const localMeal = useRef("");
  const receptive = linked && automatic && !hidden && !action && (!cue || cue.kind === "hover");
  const steady = useSteadyActivity(receptive ? phase : undefined,
    (phase === "idle" && typing) || (phase === "working" && !!thinking));
  const pondering = !!companion && phase === "working" && (linked ? steady : thinking);
  const listening = linked ? phase === "idle" && steady : typing;
  const rotation = usePetRotation(library, rules, phase, hidden || !!workflow.run || !!pinned || !!action || !!cue || !!pondering,
    listening, pick, lastMeal ?? localMeal, companion, workflow.events?.has("doze"));
  const [looking, setLooking] = useState<typeof cue>(null);
  const [noticed, setNoticed] = useState<typeof cue>(null);
  const chosen = cue && byName.get(cue.name);
  const attention = phase === "idle" ? role.wait : role.look;
  const noticing = !!companion && !!cue?.ready && cue.kind !== "hover" && cue.ready !== noticed?.ready &&
    chosen?.row !== attention && !pageFor(chosen?.row ?? -1);
  const look = useCallback((duration: number, schedule?: ScheduleEnd) => {
    // A custom minute-long waiting loop must not consume the actual click.
    if (schedule) schedule(Math.min(duration, 1000), () => setNoticed(cue));
    else setLooking(cue);
  }, [cue]);
  useEffect(() => {
    if (!noticing || hidden || looking !== cue) return;
    const timer = window.setTimeout(() => setNoticed(cue), 420);
    return () => window.clearTimeout(timer);
  }, [noticing, cue, looking, hidden]);
  const feedback = noticing ? companionPack.clips[attention] : chosen;
  const thoughtRow = friends ? thinkingRow(rotation.clip.row ?? role.work) : role.think;
  const thought = pondering ? clips[thoughtRow] : undefined;
  const response = event?.kind === "messageAccepted" && thought ? thought : action;
  const visible = pinned ?? response ?? feedback ?? thought ?? rotation.clip;

  useLayoutEffect(() => {
    recent.current = [visible.name, ...recent.current.filter(id => id !== visible.name)].slice(0, 3);
  }, [visible]);
  useEffect(() => { if (action) event?.selected?.(action.name, linked); }, [action, event, linked]);
  useEffect(() => { setBroken(false); }, [visible]);
  useLayoutEffect(() => { clear(); }, [phase, clear]);
  useLayoutEffect(() => { if (action || (hidden && companion)) clear(); else if (hidden || listening) clear("hover"); }, [action, companion, hidden, listening, clear]);

  const urgent = event?.kind === "turnFailed" || phase === "waitingOnApproval" || phase === "waitingOnUserInput";
  const relaxed = linked && automatic && !urgent;
  const canHover = !action && !rotation.active && !rotation.sleeping && !cue && (!linked || (!typing && rotation.pace === "auto"));
  function respond(kind: Gesture, fromMenu = false) {
    if (hidden || (kind === "hover" && !canHover)) return false;
    if (fromMenu) workflow.stop();
    else if (workflow.trigger(kind)) { clear(); return true; }
    else if (workflow.run && kind === "click") workflow.stop();
    if (!automatic && kind !== "click") return false;
    // Don't restart an ongoing response on slower taps just outside the burst window.
    if (relaxed && !fromMenu && cue && cue.kind !== "hover" &&
      (kind === "click" || kind === "repeatedClick" || kind === "puzzled")) return true;
    if (kind !== "click" && action && (event?.kind === "turnFailed" || kind === "drag")) return false;
    if (kind === "click") setBroken(false);
    if (!automatic) {
      if (pinned) setLocked(pick(manual)); else rotation.setName(pick(manual));
      return true;
    }
    let choices: Clip[];
    if ((kind === "hold" || kind === "stroke") && !pools[kind].length) return false;
    if (friends) {
      const row = visible.row ?? role.idle;
      choices = rotation.sleeping && kind !== "drag" ? sameCast(pools.wake, row) :
        friendsGesture(kind, row, phase !== "idle", kind === "click" || kind === "puzzled" ? [] : pools[kind]);
    } else if (companion?.pack && phase === "idle" && rotation.clip.row === role.sleep && kind !== "drag") {
      choices = kind === "stroke" ? [whitePack.clips[dog.listening]] : pools.wake;
    } else if (companion?.pack && phase === "idle" && kind !== "click" && kind !== "hover") {
      choices = pools[kind === "puzzled" ? "hold" : kind];
    } else if (companion && kind !== "hover") {
      const friendly = phase !== "idle" ? role.reply : kind === "repeatedClick" || kind === "puzzled" ? role.done : role.wave;
      choices = [companionPack.clips[friendly]];
    } else if (rotation.sleeping && kind !== "drag") choices = pools.wake.length ? pools.wake : [library.initial];
    else if (kind === "click") {
      const taps = sprite ? [...pools.stroke, ...pools.repeatedClick] : themed(picks.tap);
      choices = taps.some(c => c !== visible) ? taps : manual;
    } else if (kind === "puzzled") {
      choices = customized("repeatedClick") ? pools.repeatedClick : themed(picks.puzzled);
    } else choices = pools[kind];
    if (!choices.length) return false;
    if ((kind === "repeatedClick" || (linked && kind === "hover")) && choices.every(c => c === visible)) return false;
    setDismissed(reaction);
    play(kind, pick(choices), linked ? 1800 : companion ? 1000 : 2000);
    return true;
  }
  useImperativeHandle(ref, () => ({
    current: visible.name,
    pinned: !workflow.run && rules.automatic && (!broken || pinned) ? !!pinned : null,
    canChange: broken || manual.some(clip => clip !== visible),
    change: () => respond("click", true),
    pin(name) {
      if (!rules.automatic || (name !== null && !byName.has(name))) return;
      clear();
      setDismissed(reaction);
      setLocked(name);
    },
  }));
  const gestures = usePetGestures({ automatic, bindings: workflow.events, hidden, canHover, phase, relaxed,
    respond, leave: () => clear("hover"), drag: onDrag });
  const acknowledge = useCallback((duration: number, schedule?: ScheduleEnd) => {
    if (!companion) return event?.ready?.(duration);
    // A quick cheer for one task, a longer one for a streak. Repeated failures
    // get a quieter, single reaction instead of continuous head shaking.
    let minimum = event?.kind === "turnCompleted" ? 1200 : 1800;
    if (event?.accent === "comfort") minimum = 1;
    if (event?.accent === "celebrate") minimum = 2200;
    event?.ready?.(duration, minimum, schedule);
  }, [event, companion]);
  const ready = action ? acknowledge : noticing ? look : cue ? cue.ready : rotation.ready;
  let pace: Pace = visible === rotation.clip ? rotation.pace : "auto";
  if (pinned || urgent) pace = "direct";
  else if (noticing && visible === feedback) pace = "notice";
  else if (cue) pace = "gesture";
  return <button className={docked ? "pet-player pet-docked" : "pet-player"} type="button" aria-label="切换桌宠动作"
    aria-haspopup={onDrag ? "menu" : undefined} aria-keyshortcuts={onDrag ? "Shift+F10" : undefined}
    title={onDrag ? undefined : rules.automatic ? "点击、长按或来回抚摸" : "点击切换动作"} {...gestures}>
    {workflow.run && !hidden && <Performance run={workflow.run} phase={phase} end={workflow.end} ready={workflow.ready} />}
    {broken && !workflow.run && "无法播放，点击切换"}
    {!broken && !hidden && !workflow.visible && (sprite && visible.row !== undefined
      ? <SpriteFrame sprite={sprite} row={visible.row} pace={sprite.pack ? pace : undefined} onReady={ready} />
      : <PetImage clip={visible} onBroken={() => setBroken(true)} onReady={ready} />)}
  </button>;
}
