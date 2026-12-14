import { getCurrentWindow } from "@tauri-apps/api/window";
import { PawPrint, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, type PropsWithChildren, type ReactElement } from "react";
import { loadClips, mountPetController, packKey, petWindowLabel, playback, rulesKey, type PetState } from "./petController";
import { PetPlayer } from "./PetPlayer";
import { PetPage } from "./PetPage";
import { usePetReaction, type Reaction } from "./usePetReaction";
import type { PluginPageProps } from "../../plugins/registry";

const PetContext = createContext<PetState | null>(null);
const ReactionContext = createContext<Reaction | null>(null);

function PetProvider({ children }: PropsWithChildren): ReactElement {
  const [state, setState] = useState<PetState | null>(null);
  const reaction = usePetReaction(state?.mode ?? "off");
  useEffect(() => mountPetController(setState), []);
  return <PetContext.Provider value={state}>
    <ReactionContext.Provider value={reaction}>{children}</ReactionContext.Provider>
  </PetContext.Provider>;
}

function PetSettings(props: PluginPageProps): ReactElement {
  const pet = useContext(PetContext);
  const inspect = pet?.inspectPack;
  const ready = pet && !pet.busy && !pet.error;
  useEffect(() => { if (ready) inspect?.(); }, [inspect, ready]);
  return <PetPage {...props} pet={pet} />;
}

function InlinePet(): ReactElement | null {
  const pet = useContext(PetContext);
  const reaction = useContext(ReactionContext);
  return pet?.mode === "inline" && pet.rules ? <PetPlayer key={JSON.stringify(pet.rules)} clips={pet.clips} rules={pet.rules} reaction={reaction} /> : null;
}

function FloatingPet(): ReactElement {
  const reaction = usePetReaction("overlay");
  const [pack, setPack] = useState<ReturnType<typeof playback> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let revision = 0;
    let custom = false;
    async function refresh() {
      const request = ++revision;
      try {
        custom = !!localStorage.getItem(packKey);
        const clips = await loadClips(custom);
        if (revision !== request) return;
        setPack(playback(clips, custom));
        setError(clips.length ? "" : "未找到桌宠素材");
      } catch (reason) { if (request === revision) setError(String(reason)); }
    }
    function changed(event: StorageEvent) {
      if (event.key === packKey) void refresh();
      else if (event.key === rulesKey(custom)) setPack(current => current && playback(current.clips, custom));
    }
    queueMicrotask(() => { if (!revision) void refresh(); });
    window.addEventListener("storage", changed);
    return () => { revision++; window.removeEventListener("storage", changed); };
  }, []);
  const report = (reason: unknown) => setError(String(reason));
  const close = () => void getCurrentWindow().close().catch(report);
  return <div className="pet-overlay" onContextMenu={event => event.preventDefault()} onKeyDown={event => { if (event.key === "Escape") close(); }}>
    {pack?.rules && <PetPlayer key={JSON.stringify(pack.rules)} clips={pack.clips} rules={pack.rules} reaction={reaction} onDrag={() => void getCurrentWindow().startDragging().catch(report)} />}
    <button className="pet-close" title="关闭桌宠" aria-label="关闭桌宠" onClick={close}><X /></button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export const desktopPet = {
  id: "pet",
  Provider: PetProvider,
  Workspace: InlinePet,
  page: { label: "桌宠", Icon: PawPrint, Panel: PetSettings },
  window: { label: petWindowLabel, View: FloatingPet },
} as const;
