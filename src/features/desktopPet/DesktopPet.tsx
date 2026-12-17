import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PawPrint } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { libraryKey, loadClips, mountPetController, petWindowLabel, playback, rulesKey, type PetState } from "./petController";
import { PetPlayer, type PetControls } from "./PetPlayer";
import { PetPage } from "./PetPage";
import { useSprite, type SpriteStore } from "./useSprite";
import { usePetReaction, type Mood } from "./usePetReaction";
import type { PluginPageProps, PluginProviderProps, ShellPlugin } from "../../plugins/api";

const PetContext = createContext<PetState | null>(null);
const SpriteContext = createContext<SpriteStore | null>(null);
const ReactionContext = createContext<Mood & { lastMeal?: RefObject<string> }>({ phase: "idle", reaction: null });

function PetProvider({ children, subscribe }: PluginProviderProps): ReactElement {
  const [state, setState] = useState<PetState | null>(null);
  const reaction = usePetReaction(state?.mode ?? "off", subscribe);
  const sprites = useSprite();
  const lastMeal = useRef("");
  useEffect(() => mountPetController(setState), []);
  return <SpriteContext.Provider value={sprites}><PetContext.Provider value={state}>
    <ReactionContext.Provider value={{...reaction, lastMeal}}>{children}</ReactionContext.Provider>
  </PetContext.Provider></SpriteContext.Provider>;
}

function PetSettings(props: PluginPageProps): ReactElement {
  const pet = useContext(PetContext);
  const inspect = pet?.inspectPack;
  const ready = pet && !pet.busy && !pet.error && pet.count !== 0;
  useEffect(() => { if (ready) inspect?.(); }, [inspect, ready]);
  return <PetPage {...props} pet={pet} sprites={useContext(SpriteContext)} />;
}

function InlinePet({ docked }: { docked?: boolean }): ReactElement | null {
  const pet = useContext(PetContext);
  const reaction = useContext(ReactionContext);
  const sprite = useContext(SpriteContext)?.active;
  return pet?.mode === "inline" && pet.rules ? <PetPlayer sprite={sprite} docked={docked} key={sprite ? sprite.pack ?? "sprite" : JSON.stringify(pet.rules)} clips={pet.clips} rules={pet.rules} {...reaction} /> : null;
}

function FloatingPet(): ReactElement {
  const { active: sprite, error: spriteError } = useSprite();
  const reaction = usePetReaction("overlay");
  const [pack, setPack] = useState<ReturnType<typeof playback> | null>(null);
  const [error, setError] = useState("");
  const [operationError, setOperationError] = useState("");
  const controls = useRef<PetControls>(null);
  const menuOpen = useRef(false);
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
  const report = (reason: unknown) => setOperationError(String(reason));
  const close = () => void getCurrentWindow().close().catch(report);
  function drag() {
    setOperationError("");
    void getCurrentWindow().startDragging().catch(report);
  }
  async function showMenu(keyboard: boolean) {
    if (menuOpen.current) return;
    menuOpen.current = true;
    setOperationError("");
    const snapshot = controls.current;
    try {
      const choice = await invoke<"change" | "pin" | "resume" | "close" | null>("plugin:desktop-pet|show_menu", {
        keyboard, canChange: snapshot?.canChange ?? false, pinned: snapshot?.pinned ?? null,
      });
      if (choice === "close") close();
      if (choice === "change") controls.current?.change();
      if (choice === "pin" && snapshot) controls.current?.pin(snapshot.current);
      if (choice === "resume") controls.current?.pin(null);
    } catch (reason) { report(reason); }
    finally { menuOpen.current = false; }
  }
  return <div className="pet-overlay" tabIndex={pack?.rules ? undefined : 0}
    onContextMenu={event => { event.preventDefault(); void showMenu(event.button !== 2); }}
    onKeyDown={event => { if (event.key === "Escape" && !menuOpen.current && !event.repeat) close(); }}>
    {pack?.rules && <PetPlayer sprite={sprite} ref={controls} key={sprite ? sprite.pack ?? "sprite" : JSON.stringify(pack.rules)} clips={pack.clips} rules={pack.rules} {...reaction} onDrag={drag} />}
    {(operationError || error || spriteError) && <span role="alert">{operationError || error || spriteError}</span>}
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
