import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, TauriEvent, type UnlistenFn } from "@tauri-apps/api/event";
import { defaultRules, parseRules, withoutClip, type Clip, type PetRules } from "./petRules";

export const petWindowLabel = "desktop-pet";
export const petModes = [
  { value: "inline", label: "窗口内" },
  { value: "floating", label: "桌面悬浮" },
  { value: "off", label: "关闭" },
] as const;
type Mode = typeof petModes[number]["value"];
const key = "xizhou.desktop-pet";
export const rulesKey = `${key}.rules.local`;
export const libraryKey = `${key}.libraryRevision`;

type LibraryEdit = { type: "import"; paths: string[] } | { type: "folder"; path: string; selected: string[] | null }
  | { type: "rename"; id: string; label: string } | { type: "delete"; id: string };

export function loadClips() {
  return invoke<Clip[]>("plugin:desktop-pet|clips");
}

export function playback(clips: Clip[]) {
  if (!clips.length) return { clips, rules: null, recovery: "" };
  try {
    const saved = localStorage.getItem(rulesKey);
    let recovery = "";
    const rules = saved ? parseRules(saved, clips, () => {
      recovery = "部分素材不可用，已跳过失效关联。应用规则后保存修复。";
    }) : defaultRules(clips);
    return { clips, rules, recovery };
  } catch (error) {
    return { clips, rules: defaultRules(clips), recovery: `已暂用默认规则：${String(error)}。应用规则后替换原配置。` };
  }
}

export type PetState = {
  mode: Mode;
  clips: Clip[];
  rules: PetRules | null;
  count: number | null;
  busy: boolean;
  error: string;
  recovery: string;
  inspectPack: () => void;
  editLibrary: (change: LibraryEdit) => Promise<number>;
  applyRules: (rules: PetRules) => PetRules;
  selectMode: (mode: Mode) => void;
};

// One controller per main-window mount. Only this window owns the preference.
export function mountPetController(publish: (state: PetState) => void): () => void {
  let active = true;
  let state: PetState = { mode: "off", clips: [], rules: null, count: null, busy: false, error: "", recovery: "", inspectPack, selectMode, applyRules, editLibrary };
  let stopWatching: UnlistenFn | undefined;
  let changingMode = false;
  function update(changes: Partial<PetState>) {
    if (!active) return;
    state = { ...state, ...changes };
    publish(state);
  }

  async function inspectPack() {
    if (!active || state.busy || state.clips.length) return;
    if (!isTauri()) { update({ error: "请在桌面端读取桌宠素材" }); return; }
    update({ busy: true, error: "" });
    try {
      const clips = await loadClips();
      update({ ...playback(clips), count: clips.length });
    }
    catch (error) { update({ error: String(error) }); }
    finally { update({ busy: false }); }
  }

  async function editLibrary(change: LibraryEdit) {
    if (!active || state.busy) throw new Error("桌宠正在加载");
    update({ busy: true });
    try {
      const added = await invoke<Clip[]>("plugin:desktop-pet|edit_library", { change });
      if (!active) return 0;
      if (change.type === "rename") {
        update({ clips: state.clips.map(c => c.name === change.id ? { ...c, label: change.label.trim() } : c) });
        return 0;
      }
      if (change.type !== "delete" && !added.length) return 0;
      const clips = change.type === "delete" ? state.clips.filter(c => c.name !== change.id) : [...state.clips, ...added];
      let rules = state.rules;
      if (!clips.length) rules = null;
      else if (!rules) rules = defaultRules(clips);
      else if (change.type === "delete") rules = withoutClip(rules, change.id, clips);
      update({ clips, rules, count: clips.length });
      try {
        if (change.type === "delete" && !state.recovery) {
          if (!rules) localStorage.removeItem(rulesKey);
          else localStorage.setItem(rulesKey, JSON.stringify(rules));
        }
        localStorage.setItem(libraryKey, crypto.randomUUID());
      } catch (reason) { update({ error: `素材已更新，但播放设置同步失败：${String(reason)}` }); }
      if (!clips.length && state.mode === "floating") {
        try {
          await invoke("plugin:desktop-pet|set_visible", { visible: false });
          releaseWatcher();
          commit("off");
        } catch (reason) { update({ error: `无法关闭悬浮窗：${String(reason)}` }); }
      }
      return added.length;
    } finally { update({ busy: false }); }
  }

  function applyRules(rules: PetRules) {
    if (!active || state.busy) throw new Error("桌宠正在加载");
    const validated = parseRules(JSON.stringify(rules), state.clips);
    localStorage.setItem(rulesKey, JSON.stringify(validated));
    update({ rules: validated, error: "", recovery: "" });
    return validated;
  }

  function commit(mode: Mode, { clips, restore = false }: { clips?: Clip[]; restore?: boolean } = {}) {
    if (!active) return;
    update({ mode, ...(clips ? { ...playback(clips), count: clips.length } : {}) });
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
      await invoke("plugin:desktop-pet|set_visible", { visible: true });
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
        const count = state.count ?? await invoke<number>("plugin:desktop-pet|count");
        if (!active) return;
        if (state.count === null) update({ count });
        if (!count) return;
        await openOverlay();
        // A native close may arrive before the command resolves.
        if (stopWatching) commit("floating", { restore });
        else commit("off");
      } else {
        const clips = mode === "inline" && !state.clips.length ? await loadClips() : undefined;
        if (!active) return;
        if (stopWatching) {
          await invoke("plugin:desktop-pet|set_visible", { visible: false });
          releaseWatcher();
        }
        commit(mode, { clips, restore });
      }
    } catch (error) {
      if (!active) return;
      if (restore && mode === "floating" && state.count) {
        try {
          const clips = await loadClips();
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
      if (saved === "off") publish(state);
      else void selectMode(saved === "floating" ? "floating" : "inline", true);
    } catch (error) { update({ error: String(error) }); }
  });
  return () => {
    active = false;
    releaseWatcher();
  };
}
