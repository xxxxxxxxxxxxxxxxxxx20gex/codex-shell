import { getCurrentWindow } from "@tauri-apps/api/window";
import { PawPrint, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { libraryKey, loadClips, mountPetController, petWindowLabel, playback, rulesKey, type PetState } from "./petController";
import { PetPlayer } from "./PetPlayer";
import { PetPage } from "./PetPage";
import { usePetReaction, type Mood } from "./usePetReaction";
import type { PluginPageProps, PluginProviderProps, ShellPlugin } from "../../plugins/api";

const PetContext = createContext<PetState | null>(null);
const ReactionContext = createContext<Mood & { lastMeal?: RefObject<string> }>({ phase: "idle", reaction: null });

function PetProvider({ children, subscribe }: PluginProviderProps): ReactElement {
  const [state, setState] = useState<PetState | null>(null);
  const reaction = usePetReaction(state?.mode ?? "off", subscribe);
  const lastMeal = useRef("");
  useEffect(() => mountPetController(setState), []);
  return <PetContext.Provider value={state}>
    <ReactionContext.Provider value={{...reaction, lastMeal}}>{children}</ReactionContext.Provider>
  </PetContext.Provider>;
}

function PetSettings(props: PluginPageProps): ReactElement {
  const pet = useContext(PetContext);
  const inspect = pet?.inspectPack;
  const ready = pet && !pet.busy && !pet.error && pet.count !== 0;
  useEffect(() => { if (ready) inspect?.(); }, [inspect, ready]);
  return <PetPage {...props} pet={pet} />;
}

function InlinePet({ docked }: { docked?: boolean }): ReactElement | null {
  const pet = useContext(PetContext);
  const reaction = useContext(ReactionContext);
  return pet?.mode === "inline" && pet.rules ? <PetPlayer docked={docked} key={JSON.stringify(pet.rules)} clips={pet.clips} rules={pet.rules} {...reaction} /> : null;
}

function FloatingPet(): ReactElement {
  const reaction = usePetReaction("overlay");
  const [pack, setPack] = useState<ReturnType<typeof playback> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let revision = 0;
    async function load() {
      if (revision < 0) return;
      const current = ++revision;
      try {
        const clips = await loadClips();
        if (revision !== current) return;
        setPack(playback(clips));
        setError(clips.length ? "" : "未找到桌宠素材");
      } catch (reason) { if (revision === current) setError(String(reason)); }
    }
    function changed(event: StorageEvent) {
      if (event.key === libraryKey) void load();
      if (event.key === rulesKey) setPack(current => current && playback(current.clips));
    }
    queueMicrotask(load);
    window.addEventListener("storage", changed);
    return () => { revision = -1; window.removeEventListener("storage", changed); };
  }, []);
  const report = (reason: unknown) => setError(String(reason));
  const close = () => void getCurrentWindow().close().catch(report);
  function drag() {
    setError("");
    void getCurrentWindow().startDragging().catch(report);
  }
  return <div className="pet-overlay" onContextMenu={event => event.preventDefault()} onKeyDown={event => { if (event.key === "Escape") close(); }}>
    {pack?.rules && <PetPlayer key={JSON.stringify(pack.rules)} clips={pack.clips} rules={pack.rules} {...reaction} onDrag={drag} />}
    <button className="pet-close" title="关闭桌宠" aria-label="关闭桌宠" onClick={close}><X /></button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export const desktopPet = {
  apiVersion: 1,
  id: "pet",
  Provider: PetProvider,
  widgets: { welcome: InlinePet, conversationDock: () => <InlinePet docked /> },
  page: { label: "桌宠", Icon: PawPrint, Panel: PetSettings },
  window: { label: petWindowLabel, View: FloatingPet },
} as const satisfies ShellPlugin;
