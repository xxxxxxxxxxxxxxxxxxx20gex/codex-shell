import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import "./DesktopPet.css";

const key = "xizhou.desktop-pet";
const options = { inline: "窗口内", floating: "桌面悬浮", off: "关闭" };
type Mode = keyof typeof options;
type State = { mode: Mode; clips: string[]; busy: boolean; error: string };
let state: State = { mode: "off", clips: [], busy: false, error: "" };
const listeners = new Set<() => void>();
function update(changes: Partial<State>) {
  state = { ...state, ...changes };
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function usePet() { return useSyncExternalStore(subscribe, () => state); }

async function selectMode(mode: Mode) {
  if (state.busy) return;
  update({ busy: true, error: "" });
  try {
    await invoke("set_desktop_pet", { visible: mode === "floating" });
    update({ mode });
    localStorage.setItem(key, mode);
  } catch (error) {
    update({ error: String(error) });
  } finally { update({ busy: false }); }
}

export async function startPet(floating: boolean) {
  if (!isTauri()) return;
  if (!floating) window.addEventListener("storage", event => {
    if (event.key === key && event.newValue === "off") update({ mode: "off" });
  });
  try {
    const clips = await invoke<string[]>("desktop_pet_clips");
    const saved = localStorage.getItem(key);
    update({ clips, mode: saved === "off" ? "off" : "inline" });
    if (!floating && clips.length && saved === "floating") await selectMode("floating");
  } catch (error) { update({ error: String(error) }); }
}

export function PetSettings() {
  const { clips, mode, busy, error } = usePet();
  return <div className="preferences-section">
    <h3>桌宠</h3>
    {clips.length ? <>
      <div className="theme-options" role="group" aria-label="桌宠位置">
        {(Object.keys(options) as Mode[]).map(value => <button type="button" key={value}
          className={`theme-option ${mode === value ? "active" : ""}`} aria-pressed={mode === value}
          disabled={busy} onClick={() => void selectMode(value)}>
          <strong>{options[value]}{mode === value && <Check aria-hidden="true" />}</strong>
        </button>)}
      </div>
      <small className="preferences-hint">{clips.length} 个动作 · 点击切换，悬浮时可拖动</small>
    </> : <p className="preferences-hint">将 GIF 放入 %LOCALAPPDATA%\com.codexshell.desktop\plugins\desktop-pets\源码\assets 后重启栖舟。</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function PetPlayer({ clips, floating = false }: { clips: string[]; floating?: boolean }) {
  const [index, setIndex] = useState(0);
  const [media] = useState(() => matchMedia("(prefers-reduced-motion: reduce)"));
  const [still, setStill] = useState(media.matches || document.hidden);
  const [broken, setBroken] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const sync = () => setStill(media.matches || document.hidden);
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [media]);
  useEffect(() => {
    const target = canvas.current;
    if (!still || !target) return;
    const image = new Image();
    image.onload = () => {
      target.width = image.naturalWidth;
      target.height = image.naturalHeight;
      target.getContext("2d")?.drawImage(image, 0, 0);
    };
    image.onerror = () => setBroken(true);
    image.src = clips[index];
    return () => { image.onload = image.onerror = null; };
  }, [still, clips, index]);
  return <button className="pet-player" type="button" aria-label="切换桌宠动作" title="点击切换动作"
    onPointerDown={event => {
      dragged.current = false;
      if (floating && event.button === 0) origin.current = { x: event.screenX, y: event.screenY };
    }}
    onPointerMove={event => {
      const from = origin.current;
      if (!from || !(event.buttons & 1) || Math.hypot(event.screenX - from.x, event.screenY - from.y) < 5) return;
      dragged.current = true;
      origin.current = null;
      void getCurrentWindow().startDragging().catch(error => update({ error: String(error) }));
    }}
    onPointerCancel={() => { origin.current = null; }} onPointerUp={() => { origin.current = null; }}
    onClick={event => {
      if (event.detail && dragged.current) return;
      setBroken(false);
      setIndex((index + 1 + Math.floor(Math.random() * (clips.length - 1))) % clips.length);
    }}>
    {broken ? "无法播放，点击切换" : still ? <canvas ref={canvas} /> :
      <img src={clips[index]} alt="" draggable={false} onError={() => setBroken(true)} />}
  </button>;
}

export function DesktopPet({ floating = false }: { floating?: boolean }) {
  const { clips, mode, error } = usePet();
  if (!floating) return mode === "inline" && clips.length ? <PetPlayer clips={clips} /> : null;
  const close = () => {
    localStorage.setItem(key, "off");
    void getCurrentWindow().close().catch(reason => update({ error: String(reason) }));
  };
  return <div className="pet-overlay" onContextMenu={event => event.preventDefault()} onKeyDown={event => { if (event.key === "Escape") close(); }}>
    {clips.length > 0 && <PetPlayer clips={clips} floating />}
    <button className="pet-close" title="关闭桌宠" aria-label="关闭桌宠" onClick={close}><X /></button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
