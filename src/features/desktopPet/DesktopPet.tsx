import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, PawPrint, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import { PetPlayer } from "./PetPlayer";

const key = "xizhou.desktop-pet";
const options = { inline: "窗口内", floating: "桌面悬浮", off: "关闭" };
type Mode = keyof typeof options;
type PetState = { mode: Mode; clips: string[]; busy: boolean; error: string };
const PetContext = createContext<(PetState & { selectMode: (mode: Mode) => void }) | null>(null);

function usePetWindow(floating: boolean) {
  const [state, setState] = useState<PetState>({ mode: "off", clips: [], busy: false, error: "" });
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    function onStorage(event: StorageEvent) {
      if (event.key === key && event.newValue === "off") setState(prev => ({ ...prev, mode: "off" }));
    }
    async function load() {
      if (!active) return;
      let clips: string[] = [];
      try {
        clips = await invoke<string[]>("desktop_pet_clips");
        if (!active) return;
        if (floating && !clips.length) throw new Error("未找到桌宠素材");
        const saved = floating ? "floating" : localStorage.getItem(key);
        const mode = saved === "off" || saved === "floating" ? saved : "inline";
        if (!floating && clips.length && mode === "floating") await invoke("set_desktop_pet", { visible: true });
        if (active) setState({ clips, mode, busy: false, error: "" });
      } catch (error) {
        if (active) setState({ clips, mode: "inline", busy: false, error: String(error) });
      }
    }
    if (!floating) window.addEventListener("storage", onStorage);
    queueMicrotask(load);
    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
    };
  }, [floating]);
  return [state, setState] as const;
}

function PetProvider({ children }: PropsWithChildren) {
  const [state, setState] = usePetWindow(false);
  async function selectMode(mode: Mode) {
    if (state.busy || (mode === state.mode && !state.error)) return;
    setState(prev => ({ ...prev, busy: true, error: "" }));
    try {
      await invoke("set_desktop_pet", { visible: mode === "floating" });
      setState(prev => ({ ...prev, mode }));
      localStorage.setItem(key, mode);
    } catch (error) {
      setState(prev => ({ ...prev, error: String(error) }));
    } finally {
      setState(prev => ({ ...prev, busy: false }));
    }
  }
  return <PetContext.Provider value={{ ...state, selectMode }}>{children}</PetContext.Provider>;
}

function PetSettings() {
  const pet = useContext(PetContext);
  if (!pet) return null;
  const { clips, mode, busy, error, selectMode } = pet;
  return <div className="preferences-section">
    <h3>桌宠</h3>
    {clips.length ? <>
      <div className="theme-options" role="group" aria-label="桌宠位置">
        {(Object.keys(options) as Mode[]).map(value => <button type="button" key={value}
          className={`theme-option ${mode === value ? "active" : ""}`} aria-pressed={mode === value}
          disabled={busy} onClick={() => selectMode(value)}>
          <strong>{options[value]}{mode === value && <Check aria-hidden="true" />}</strong>
        </button>)}
      </div>
      <small className="preferences-hint">{clips.length} 个动作 · 点击切换，悬浮时可拖动</small>
    </> : !error && <p className="preferences-hint">将 GIF 放入 %LOCALAPPDATA%\com.codexshell.desktop\plugins\desktop-pets\源码\assets 后重启栖舟。</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function InlinePet() {
  const pet = useContext(PetContext);
  return pet?.mode === "inline" ? <PetPlayer clips={pet.clips} /> : null;
}

function FloatingPet() {
  const [{ clips, error }, setState] = usePetWindow(true);
  const report = (reason: unknown) => setState(prev => ({ ...prev, error: String(reason) }));
  async function close() {
    try {
      localStorage.setItem(key, "off");
      await getCurrentWindow().close();
    } catch (reason) { report(reason); }
  }
  return <div className="pet-overlay" onContextMenu={event => event.preventDefault()} onKeyDown={event => { if (event.key === "Escape") void close(); }}>
    <PetPlayer clips={clips} onDrag={() => void getCurrentWindow().startDragging().catch(report)} />
    <button className="pet-close" title="关闭桌宠" aria-label="关闭桌宠" onClick={close}><X /></button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export const desktopPet = {
  id: "pet",
  Provider: PetProvider,
  Workspace: InlinePet,
  settings: { label: "桌宠", Icon: PawPrint, Panel: PetSettings },
  window: { label: "desktop-pet", View: FloatingPet },
} as const;
