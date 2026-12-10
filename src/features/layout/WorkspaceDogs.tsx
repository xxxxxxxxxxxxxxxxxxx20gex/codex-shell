import { useEffect, useRef, useState, type PointerEvent } from "react";
import { workspaceDogPaths } from "./workspaceDogPaths";
import "./WorkspaceDogs.css";

/** Local decoration only: no conversation state or global pointer listeners. */
export function WorkspaceDogs() {
  const root = useRef<HTMLDivElement>(null);
  const [greeting, setGreeting] = useState<number | null>(null);
  const [greetingVersion, setGreetingVersion] = useState(0);
  const [hidden, setHidden] = useState(document.hidden);

  useEffect(() => {
    const onVisibility = () => {
      setHidden(document.hidden);
      if (document.hidden) {
        setGreeting(null);
        root.current?.style.setProperty("--dog-look", "0deg");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (greeting === null) return;
    const timer = window.setTimeout(() => setGreeting(null), 900);
    return () => window.clearTimeout(timer);
  }, [greeting, greetingVersion]);

  function look(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
    event.currentTarget.style.setProperty("--dog-look", `${x * 4}deg`);
  }

  return <div ref={root} className="workspace-dogs" data-paused={hidden || undefined}
    onPointerMove={look} onPointerLeave={() => root.current?.style.setProperty("--dog-look", "0deg")}
    onPointerCancel={() => root.current?.style.setProperty("--dog-look", "0deg")}
    onKeyDown={event => { if (event.key === "Escape") setGreeting(null); }}>
    <svg viewBox="0 0 820 610" aria-hidden="true" focusable="false">
      <ellipse className="dog-shadow" cx="224" cy="554" rx="132" ry="9" />
      <ellipse className="dog-shadow" cx="618" cy="554" rx="113" ry="9" />
      {workspaceDogPaths.map((paths, index) => <g key={index} transform={`translate(${index === 0 ? 24 : 430} 0)`}>
        <g key={greeting === index ? greetingVersion : "idle"} className={`dog-pose ${index === 1 ? "dog-pose--white" : ""}`} data-greeting={greeting === index || undefined}>
          <g className="dog-body">
            {paths.map(({ d, fill, transform, eye }, pathIndex) => <g key={pathIndex} transform={transform}>
              <path className={eye ? "dog-eye" : undefined} d={d} fill={fill} />
            </g>)}
          </g>
        </g>
      </g>)}
    </svg>
    {["米色", "白色"].map((color, index) => <button key={color} type="button"
      className={`workspace-dog workspace-dog--${index === 0 ? "beige" : "white"}`}
      data-greeting={greeting === index || undefined}
      aria-label={`和${color}小狗打招呼`} title="点一下，打个招呼"
      onClick={() => { setGreeting(index); setGreetingVersion(version => version + 1); }} />)}
  </div>;
}
