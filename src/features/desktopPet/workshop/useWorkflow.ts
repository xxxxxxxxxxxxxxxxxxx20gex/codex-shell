import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dozeDelay, phases, type Clip } from "../petRules";
import type { Sprite } from "../sprite";
import type { Mood } from "../usePetReaction";
import { critical, start, type Plan, type Trigger } from "./graph";
import { library } from "./library";
import { watchPlan } from "./plans";
import type { Run } from "./Performance";

type Live = Run & { event: Trigger };
const sustained = new Set<Trigger>([...phases, "typing", "thinking"]);
const outcomes = new Set<Trigger>(["turnCompleted", "turnInterrupted", "turnFailed"]);

export function useWorkflow(clips: Clip[], enabled: boolean, { phase, reaction, typing, thinking }: Mood, sprite?: Sprite) {
  const [plan, setPlan] = useState<Plan>();
  const [run, show] = useState<Live>();
  const [visible, setVisible] = useState(false);
  const current = useRef<Live | undefined>(undefined);
  const handled = useRef<Mood["reaction"]>(null);
  const [consumed, consume] = useState<Mood["reaction"]>(null);
  const [resume, refresh] = useState(0);
  useEffect(() => watchPlan(setPlan), []);
  const configured = useMemo(() => {
    if (!plan || !enabled) return;
    const items = library(clips, plan.media, sprite);
    const flows = plan.flows.filter(f => f.enabled && f.steps.every(s => s.kind !== "play" || items.has(s.action)));
    return { items, flows, events: new Set(flows.map(f => start(f).event)) };
  }, [plan, clips, enabled, sprite]);
  const stop = useCallback(() => {
    current.current = undefined;
    show(undefined);
    setVisible(false);
  }, []);
  const trigger = useCallback((event: Trigger, time?: string) => {
    if (!configured || document.hidden) return false;
    const flow = configured.flows.find(f => start(f).event === event && (!time || start(f).time === time));
    if (!flow) return false;
    const old = current.current;
    if (old && (old.flow === flow || (!critical(event) && !outcomes.has(event) && (critical(old.event) || old.flow.priority > flow.priority)))) return true;
    if (critical(phase) && !critical(event)) return false;
    current.current = { flow, library: configured.items, event, base: sprite?.pack ? sprite : undefined };
    show(current.current);
    return true;
  }, [configured, phase, sprite]);
  const state = phase === "working" && thinking ? "thinking" : phase === "idle" && typing ? "typing" : phase;
  useLayoutEffect(stop, [configured, stop]);
  useEffect(() => {
    if (!configured?.events.has("doze") || state !== "idle") return;
    const timer = window.setTimeout(() => trigger("doze"), dozeDelay);
    return () => window.clearTimeout(timer);
  }, [configured, state, trigger]);
  useLayoutEffect(() => {
    const old = current.current;
    if (!old || (outcomes.has(old.event) && phase === "idle")) return;
    if (old.event === "messageAccepted" && phase === "working") return;
    stop();
  }, [phase, stop]);
  useEffect(() => {
    if (!configured || !reaction || handled.current === reaction) return;
    handled.current = reaction;
    if (trigger(reaction.kind)) consume(reaction);
    else if (critical(reaction.kind) || outcomes.has(reaction.kind)) stop();
  }, [reaction, trigger, stop, configured]);
  useEffect(() => {
    if (!configured) return;
    const old = current.current;
    if (old && ((old.event === "doze" && state !== "idle") ||
      ((old.event === "thinking" || old.event === "typing") && old.event !== state))) stop();
    const respond = () => {
      const playing = current.current;
      if (playing && !sustained.has(playing.event)) return;
      if (!trigger(state) && state !== phase) trigger(phase);
    };
    if (critical(state)) { respond(); return; }
    const timer = window.setTimeout(respond, 520);
    return () => window.clearTimeout(timer);
  }, [configured, state, phase, trigger, stop, resume]);
  useEffect(() => {
    if (!configured?.flows.some(f => start(f).event === "clock")) return;
    let timer: number;
    function schedule() {
      timer = window.setTimeout(() => {
        const now = new Date();
        trigger("clock", `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
        schedule();
      }, 60000 - Date.now() % 60000);
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [configured, trigger]);
  function end() {
    const interrupted = current.current && !sustained.has(current.current.event);
    stop();
    if (interrupted) refresh(n => n + 1);
  }
  return { run, trigger, events: configured?.events, stop, end, consumed, visible, ready: () => setVisible(true) };
}
