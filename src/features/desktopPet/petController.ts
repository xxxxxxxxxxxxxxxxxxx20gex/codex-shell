import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, TauriEvent, type UnlistenFn } from "@tauri-apps/api/event";
import { defaultRules, parseRules, type Clip, type PetRules } from "./petRules";

export const petWindowLabel = "desktop-pet";
export const petModes = [
  { value: "inline", label: "窗口内" },
  { value: "floating", label: "桌面悬浮" },
  { value: "off", label: "关闭" },
] as const;
type Mode = typeof petModes[number]["value"];
const key = "xizhou.desktop-pet";
export const packKey = `${key}.pack`;
export const rulesKey = (custom: boolean) => `${key}.rules.${custom ? "custom" : "local"}`;

export function loadClips(custom: boolean) {
  return invoke<Clip[]>("desktop_pet_clips", { custom });
}

export function playback(clips: Clip[], custom: boolean) {
  if (!clips.length) return { clips, rules: null, error: "" };
  try {
    const saved = localStorage.getItem(rulesKey(custom));
    return { clips, rules: saved ? parseRules(saved, clips) : defaultRules(clips), error: "" };
  } catch (error) {
    return { clips, rules: defaultRules(clips), error: `已暂用默认规则：${String(error)}` };
  }
}

export type PetState = {
  mode: Mode;
  clips: Clip[];
  custom: boolean;
  rules: PetRules | null;
  count: number | null;
  busy: boolean;
  error: string;
  inspectPack: () => void;
  switchPack: (custom: boolean, imported?: Clip[]) => Promise<void>;
  applyRules: (rules: PetRules) => void;
  selectMode: (mode: Mode) => void;
};

// One controller per main-window mount. Only this window owns the preference.
export function mountPetController(publish: (state: PetState) => void): () => void {
  let active = true;
  let state: PetState = { mode: "off", clips: [], custom: false, rules: null, count: null, busy: false, error: "", inspectPack, selectMode, switchPack, applyRules };
  let stopWatching: UnlistenFn | undefined;
  let changingMode = false;
  function update(changes: Partial<PetState>) {
    if (!active) return;
    state = { ...state, ...changes };
    publish(state);
  }

  async function inspectPack() {
    if (!active || state.busy || state.clips.length || state.count === 0) return;
    update({ busy: true });
    try {
      const clips = await loadClips(state.custom);
      update({ ...playback(clips, state.custom), count: clips.length });
    }
    catch (error) { update({ error: String(error) }); }
    finally { update({ busy: false }); }
  }

  function applyRules(rules: PetRules) {
    if (!active || state.busy) throw new Error("表情包正在切换");
    const text = JSON.stringify(rules);
    const validated = parseRules(text, state.clips);
    localStorage.setItem(rulesKey(state.custom), text);
    update({ rules: validated, error: "" });
  }

  async function switchPack(custom: boolean, imported?: Clip[]) {
    if (!active || state.busy) return;
    update({ busy: true, error: "" });
    try {
      const clips = imported ?? await loadClips(custom);
      if (!clips.length) throw new Error(custom ? "请先导入自定义 GIF" : "未找到原始表情包");
      if (imported) await invoke("save_desktop_pet_pack", { clips });
      if (!active) return;
      if (imported) localStorage.removeItem(rulesKey(true));
      if (custom) localStorage.setItem(packKey, crypto.randomUUID());
      else localStorage.removeItem(packKey);
      update({ ...playback(clips, custom), custom, count: clips.length });
    } catch (error) { update({ error: String(error) }); }
    finally { update({ busy: false }); }
  }

  function commit(mode: Mode, { clips, restore = false }: { clips?: Clip[]; restore?: boolean } = {}) {
    if (!active) return;
    update({ mode, ...(clips ? { ...playback(clips, state.custom), count: clips.length } : {}) });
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
        if (!changingMode) commit("off");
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
    changingMode = true;
    update({ busy: true, error: "" });
    try {
      if (mode === "floating") {
        const count = state.count ?? (state.custom ? (await loadClips(true)).length : await invoke<number>("desktop_pet_count"));
        if (!active) return;
        if (state.count === null) update({ count });
        if (!count) return;
        await openOverlay();
        // A native close may arrive before the command resolves.
        if (stopWatching) commit("floating", { restore });
        else commit("off");
      } else {
        const clips = mode === "inline" && !state.clips.length ? await loadClips(state.custom) : undefined;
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
          const clips = await loadClips(state.custom);
          commit("inline", { clips, restore });
        } catch (fallbackError) {
          update({ error: `${String(error)}；${String(fallbackError)}` });
          return;
        }
      }
      if (state.mode === "floating" && !stopWatching) commit("off");
      update({ error: String(error) });
    } finally {
      changingMode = false;
      update({ busy: false });
    }
  }

  queueMicrotask(() => {
    if (!active) return;
    if (!isTauri()) { update({ count: 0 }); return; }
    try {
      const saved = localStorage.getItem(key);
      state.custom = !!localStorage.getItem(packKey);
      if (saved === "off") publish(state);
      else void selectMode(saved === "floating" ? "floating" : "inline", true);
    } catch (error) { update({ error: String(error) }); }
  });
  return () => {
    active = false;
    releaseWatcher();
  };
}
