import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, TauriEvent, type UnlistenFn } from "@tauri-apps/api/event";

export const petWindowLabel = "desktop-pet";
export const petModes = [
  { value: "inline", label: "窗口内" },
  { value: "floating", label: "桌面悬浮" },
  { value: "off", label: "关闭" },
] as const;
type Mode = typeof petModes[number]["value"];
const key = "xizhou.desktop-pet";

export type PetState = {
  mode: Mode;
  clips: string[];
  count: number | null;
  busy: boolean;
  error: string;
  inspectPack: () => void;
  selectMode: (mode: Mode) => void;
};

// One controller per main-window mount. Only this window owns the preference.
export function mountPetController(publish: (state: PetState) => void): () => void {
  let active = true;
  let state: PetState = { mode: "off", clips: [], count: null, busy: false, error: "", inspectPack, selectMode };
  let stopWatching: UnlistenFn | undefined;
  function update(changes: Partial<PetState>) {
    if (!active) return;
    state = { ...state, ...changes };
    publish(state);
  }

  async function inspectPack() {
    if (!active || state.busy || state.count !== null) return;
    update({ busy: true });
    try { update({ count: await invoke<number>("desktop_pet_count") }); }
    catch (error) { update({ error: String(error) }); }
    finally { update({ busy: false }); }
  }

  function commit(mode: Mode, { clips = [], restore = false }: { clips?: string[]; restore?: boolean } = {}) {
    if (!active) return;
    const count = mode === "inline" ? clips.length : state.count;
    update({ mode, clips, count, error: "" });
    if (restore) return;
    try { localStorage.setItem(key, mode); }
    catch (error) { update({ error: `桌宠偏好保存失败：${String(error)}` }); }
  }

  function releaseWatcher() {
    const stop = stopWatching;
    stopWatching = undefined;
    stop?.();
  }

  async function openOverlay() {
    const reopening = !!stopWatching;
    if (!reopening) {
      // Register before creating the window so an immediate close cannot be lost.
      const stop = await listen(TauriEvent.WINDOW_DESTROYED, () => {
        if (!active || stopWatching !== stop) return;
        releaseWatcher();
        if (!state.busy) commit("off");
      }, { target: { kind: "Window", label: petWindowLabel } });
      if (!active) { stop(); return; }
      stopWatching = stop;
    }
    try {
      await invoke("set_desktop_pet", { visible: true });
    } catch (error) {
      if (!reopening) releaseWatcher();
      throw error;
    }
  }

  async function selectMode(mode: Mode, restore = false) {
    if (!active || state.busy) return;
    if (mode === state.mode && mode !== "floating" && !state.error) return;
    update({ busy: true, error: "" });
    try {
      if (mode === "floating") {
        const count = state.count ?? await invoke<number>("desktop_pet_count");
        if (!active) return;
        if (state.count === null) update({ count });
        if (!count) return;
        await openOverlay();
        // A native close may arrive before the command resolves.
        if (stopWatching) commit("floating", { restore });
        else commit("off");
      } else {
        const clips = mode === "inline" ? await invoke<string[]>("desktop_pet_clips") : [];
        if (!active) return;
        if (stopWatching) {
          await invoke("set_desktop_pet", { visible: false });
          releaseWatcher();
        }
        commit(mode, { clips, restore });
      }
    } catch (error) {
      if (!active) return;
      if (restore && mode === "floating" && state.count) {
        try {
          const clips = await invoke<string[]>("desktop_pet_clips");
          commit("inline", { clips, restore });
        } catch (fallbackError) {
          update({ error: `${String(error)}；${String(fallbackError)}` });
          return;
        }
      }
      if (state.mode === "floating" && !stopWatching) commit("off");
      update({ error: String(error) });
    } finally {
      update({ busy: false });
    }
  }

  queueMicrotask(() => {
    if (!active) return;
    if (!isTauri()) { update({ count: 0 }); return; }
    try {
      const saved = localStorage.getItem(key);
      if (saved === "off") publish(state);
      else void selectMode(saved === "floating" ? "floating" : "inline", true);
    } catch (error) { update({ error: String(error) }); }
  });
  return () => {
    active = false;
    releaseWatcher();
  };
}
