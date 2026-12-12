import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { dogGreetings } from "./workspaceDogActions";
import { workspaceDogPaths } from "./workspaceDogPaths";
import "./WorkspaceDogs.css";

/** Local decoration only: no conversation state or global pointer listeners. */
export function WorkspaceDogs() {
  const root = useRef<HTMLDivElement>(null);
  const [greeting, setGreeting] = useState<number | null>(null);
  const [greetingVersion, setGreetingVersion] = useState(0);
  const [hidden, setHidden] = useState(document.hidden);
  const [pressed, setPressed] = useState<number | null>(null);
  const cancelled = useRef(false);
  const action = greeting === null ? null : dogGreetings[greeting];

  const cancel = useCallback(() => {
    cancelled.current = true;
    setPressed(null);
    setGreeting(null);
    root.current?.style.setProperty("--dog-look", "0deg");
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      setHidden(document.hidden);
      if (document.hidden) cancel();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", cancel);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", cancel);
    };
  }, [cancel]);

  useEffect(() => {
    if (!action) return;
    const timer = window.setTimeout(() => setGreeting(null), action.duration);
    return () => window.clearTimeout(timer);
  }, [action, greetingVersion]);

  function press(index: number) {
    cancelled.current = false;
    setGreeting(null);
    setPressed(index);
  }

  function look(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
    event.currentTarget.style.setProperty("--dog-look", `${x * 4}deg`);
  }

  return <div ref={root} className="workspace-dogs" data-paused={hidden || undefined}
    onPointerMove={look} onPointerLeave={() => root.current?.style.setProperty("--dog-look", "0deg")}
    style={action ? { "--greet": `${action.duration}ms`, "--reply": `${action.replyDelay}ms` } as CSSProperties : undefined}
    onPointerCancel={cancel} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) cancel(); }}
    onKeyDown={event => { if (event.key === "Escape") cancel(); }}>
    <svg viewBox="0 0 820 610" aria-hidden="true" focusable="false">
      <ellipse className="dog-shadow" cx="224" cy="554" rx="132" ry="9" />
      <ellipse className="dog-shadow" cx="618" cy="554" rx="113" ry="9" />
      {workspaceDogPaths.map((paths, index) => <g key={index} transform={`translate(${index === 0 ? 24 : 430} 0)`}>
        <g key={greetingVersion} className={`dog-pose ${index === 1 ? "dog-pose--white" : ""}`}
          data-greeting={greeting === index || undefined} data-pet={pressed === index || undefined}
          data-motion={action && (greeting === index ? action.motion : "nod")}>
          <g className="dog-body">
            {paths.map(({ d, fill, transform, eye }, pathIndex) => <g key={pathIndex} transform={transform}>
              <path className={eye ? "dog-eye" : undefined} d={d} fill={fill} />
            </g>)}
          </g>
        </g>
        {pressed === index && <path className="dog-heart" transform={index === 0 ? "translate(275 25)" : "translate(245 42)"}
          d="M1 51 C-6 41 -40 21 -29 3 Q-17 -14 0 5 C19 -17 40 1 28 21 Q21 34 1 51Z" />}
      </g>)}
    </svg>
    {["米色", "白色"].map((color, index) => <button key={color} type="button"
      className={`workspace-dog workspace-dog--${index === 0 ? "beige" : "white"}`}
      data-greeting={greeting === index || undefined}
      aria-label={`和${color}小狗打招呼`} title="点击打招呼，按住摸摸头"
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
        setGreeting(index);
        setGreetingVersion(version => version + 1);
      }} />)}
  </div>;
}
