import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import type { WorkspacePhase } from "@xizhou/plugin-api";
import { SpriteFrame } from "../SpriteFrame";
import { switchPause } from "../spritePlayback";
import { errorMessage } from "../../../shared/errors";
import { execute, type Flow } from "./graph";
import { sheet, type Motion } from "./library";

export type Run = { flow: Flow; library: Map<string, Motion>; base?: Awaited<ReturnType<typeof sheet>> };
type Props = { run: Run; phase: WorkspacePhase; end: (error?: string) => void; focus?: (id: string) => void; ready?: () => void };

// Reuse the common atlas for the lifetime of this player's active library only.
const bases = new WeakMap<Run["library"], NonNullable<Run["base"]>>();

// Preview and the live player use the same clock. The final frame remains on
// screen during waits and decoding. A new run invalidates all old callbacks.
export function Performance({ run, phase, end, focus, ready }: Props) {
  const [frame, setFrame] = useState<ComponentProps<typeof SpriteFrame>>();
  const latest = useRef({ phase, end, focus, ready });
  useLayoutEffect(() => { latest.current = { phase, end, focus, ready }; });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const sequence = execute(run.flow, () => latest.current.phase);
    let base = run.base ?? bases.get(run.library);
    let prior: Awaited<ReturnType<typeof sheet>> | undefined;
    let timer: number;
    let token = 0;
    function stop(error?: string) {
      if (signal.aborted) return;
      controller.abort();
      window.clearTimeout(timer);
      latest.current.end(error);
    }
    async function advance() {
      if (signal.aborted) return;
      const current = ++token;
      try {
        const next = sequence.next();
        if (next.done) return stop();
        const step = next.value;
        latest.current.focus?.(step.id);
        if (step.kind === "wait") {
          timer = window.setTimeout(advance, step.ms);
          return;
        }
        const item = run.library.get(step.action);
        if (!item) throw Error("动作已移除，请重新选择");
        timer = window.setTimeout(() => stop("动作读取超时，请重试"), 15000);
        const sprite = item.local ?? (item.row === undefined ? await sheet(item, signal)
          : base ??= await sheet(run.library.get("sprite:0")!, signal));
        if (signal.aborted) return;
        if (base && !run.base) bases.set(run.library, base);
        const present = () => {
          prior = sprite;
          latest.current.ready?.();
          const story = step.hold !== undefined && step.repeat === 1 && !step.direct && item.row !== undefined && !item.local;
          setFrame({ sprite, row: item.row ?? 0, pace: step.direct ? "direct" : story ? "story" : "auto",
            speed: story && step.speed === 100 ? undefined : step.speed,
            label: item.label, cut: step.direct, onUnavailable: () => stop(`无法加载「${item.label}」`),
            onReady(duration, schedule) {
              if (signal.aborted || current !== token) return;
              window.clearTimeout(timer);
              const dwell = story ? Math.max(duration, step.hold ?? 0)
                : duration * Math.max(step.repeat, Math.ceil((step.hold ?? 0) / duration));
              schedule?.(dwell, () => { if (current === token) void advance(); });
            } });
        };
        if (prior && prior !== sprite && !step.direct) {
          window.clearTimeout(timer);
          timer = window.setTimeout(present, switchPause);
        } else present();
      } catch (error) { stop(errorMessage(error)); }
    }
    void advance();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [run]);
  return frame ? <SpriteFrame {...frame} /> : null;
}
