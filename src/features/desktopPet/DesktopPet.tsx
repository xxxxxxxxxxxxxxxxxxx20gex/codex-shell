import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, PawPrint, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, type PropsWithChildren, type ReactElement } from "react";
import { mountPetController, petModes, petWindowLabel, type PetState } from "./petController";
import { PetPlayer } from "./PetPlayer";

const PetContext = createContext<PetState | null>(null);

function PetProvider({ children }: PropsWithChildren): ReactElement {
  const [state, setState] = useState<PetState | null>(null);
  useEffect(() => mountPetController(setState), []);
  return <PetContext.Provider value={state}>{children}</PetContext.Provider>;
}

function PetSettings(): ReactElement {
  const pet = useContext(PetContext);
  const inspect = pet?.inspectPack;
  useEffect(() => { inspect?.(); }, [inspect]);
  return <div className="preferences-section">
    <h3>桌宠</h3>
    {pet?.count === 0 && <p className="preferences-hint">将 GIF 放入 %LOCALAPPDATA%\com.codexshell.desktop\plugins\desktop-pets\源码\assets 后重启栖舟。</p>}
    {pet && pet.count !== null && pet.count > 0 && <>
      <div className="theme-options" role="group" aria-label="桌宠位置">
        {petModes.map(({ value, label }) => <button type="button" key={value}
          className={`theme-option ${pet.mode === value ? "active" : ""}`} aria-pressed={pet.mode === value}
          disabled={pet.busy} onClick={() => pet.selectMode(value)}>
          <strong>{label}{pet.mode === value && <Check aria-hidden="true" />}</strong>
        </button>)}
      </div>
      <small className="preferences-hint">{pet.count} 个动作 · 点击切换，悬浮时可拖动</small>
    </>}
    {pet?.error && <p role="alert">{pet.error}</p>}
  </div>;
}

function InlinePet(): ReactElement | null {
  const pet = useContext(PetContext);
  return pet?.mode === "inline" && pet.clips.length ? <PetPlayer clips={pet.clips} /> : null;
}

function FloatingPet(): ReactElement {
  const [clips, setClips] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    queueMicrotask(async () => {
      if (!active) return;
      try {
        const pack = await invoke<string[]>("desktop_pet_clips");
        if (!active) return;
        if (pack.length) setClips(pack);
        else setError("未找到桌宠素材");
      } catch (reason) { if (active) setError(String(reason)); }
    });
    return () => { active = false; };
  }, []);
  const report = (reason: unknown) => setError(String(reason));
  const close = () => void getCurrentWindow().close().catch(report);
  return <div className="pet-overlay" onContextMenu={event => event.preventDefault()} onKeyDown={event => { if (event.key === "Escape") close(); }}>
    {clips.length > 0 && <PetPlayer clips={clips} onDrag={() => void getCurrentWindow().startDragging().catch(report)} />}
    <button className="pet-close" title="关闭桌宠" aria-label="关闭桌宠" onClick={close}><X /></button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export const desktopPet = {
  id: "pet",
  Provider: PetProvider,
  Workspace: InlinePet,
  settings: { label: "桌宠", Icon: PawPrint, Panel: PetSettings },
  window: { label: petWindowLabel, View: FloatingPet },
} as const;
