import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { createDogDeck } from "./workspaceDogActions";
import { paintDogs, type DogScene } from "./dogFrames";
import "./WorkspaceDogs.css";

/** Local decoration only: no conversation state or global pointer listeners. */
export function WorkspaceDogs() {
  const [draw] = useState(createDogDeck);
  const [scene, setGreeting] = useState<DogScene | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [motion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)"));
  const [reduced, setReduced] = useState(motion.matches);
  const redraw = useRef<(() => void) | null>(null);
  const direction = useRef(0);
  const [hidden, setHidden] = useState(document.hidden);
  const [pressed, setPressed] = useState<number | null>(null);
  const cancelled = useRef(false);
  const action = scene?.action;
  const greeting = scene?.dog;

  const cancel = useCallback(() => {
    cancelled.current = true;
    setPressed(null);
    setGreeting(null);
    direction.current = 0;
    redraw.current?.();
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      setHidden(document.hidden);
      if (document.hidden) cancel();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", cancel);
    const update = () => setReduced(motion.matches);
    motion.addEventListener("change", update);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", cancel);
      motion.removeEventListener("change", update);
    };
  }, [cancel, motion]);

  useEffect(() => {
    if (!action) return;
    const timer = window.setTimeout(() => setGreeting(null), action.duration);
    return () => window.clearTimeout(timer);
  }, [action, scene]);

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || hidden) return;
    c.setTransform(3, 0, 0, 3, 0, 0);
    const start = performance.now();
    let frame = 0;
    let previous = start;
    let look = direction.current;
    const renderFrame = (now: number) => {
      look += (direction.current - look) * (reduced ? 1 : .38);
      paintDogs(c, scene, pressed, reduced && scene ? scene.action.duration * .52 : now - start, reduced ? 0 : now, look);
    };
    function tick(now: number) {
      if (now - previous >= (scene || pressed !== null || Math.abs(look - direction.current) > .01 ? 30 : 80)) {
        renderFrame(now);
        previous = now;
      }
      frame = requestAnimationFrame(tick);
    }
    renderFrame(start);
    if (reduced) redraw.current = () => renderFrame(start);
    else frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); redraw.current = null; };
  }, [hidden, pressed, reduced, scene]);

  function press(index: number) {
    cancelled.current = false;
    setGreeting(null);
    setPressed(index);
  }

  function look(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
    direction.current = x;
    redraw.current?.();
  }

  return <div className="workspace-dogs" data-paused={hidden || undefined}
    data-reduced={reduced} onPointerMove={look} onPointerLeave={() => { direction.current = 0; redraw.current?.(); }}
    onPointerCancel={cancel} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) cancel(); }}
    onKeyDown={event => { if (event.key === "Escape") cancel(); }}>
    <canvas ref={canvas} width={486} height={369} aria-hidden="true" />
    {["米色", "白色"].map((color, index) => <button key={color} type="button"
      className={`workspace-dog workspace-dog--${index === 0 ? "beige" : "white"}`}
      data-greeting={greeting === index || undefined}
      data-motion={greeting === index ? action?.motion : action?.reply} data-pet={pressed === index || undefined}
      aria-label={`和${color}小狗打招呼`} title="点击随机互动，按住摸摸头"
      onPointerDown={event => { if (event.button === 0 && event.isPrimary) press(index); }}
      onPointerUp={event => { if (event.isPrimary) setPressed(null); }}
      onPointerLeave={event => { if (event.isPrimary && pressed === index) cancel(); }}
      onKeyDown={event => {
        if (event.key === " " && !event.repeat) press(index);
        if (event.key === "Enter") cancelled.current = false;
      }}
      onKeyUp={event => { if (event.key === " ") setPressed(null); }}
      onClick={() => {
        if (cancelled.current) return;
        setGreeting({ dog: index, action: draw(index) });
      }} />)}
  </div>;
}
