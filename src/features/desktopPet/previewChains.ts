import type { Clip } from "./petRules";
import type { SpritePack } from "./spriteTiming";

export type Chain = { name: string; steps: number[][] };
export type ChainClip = Clip & { row: number; label: string };
export const maxSteps = 16;
export const maxChains = 8;
export const maxName = 16;

export function chainKey(count: number, pack?: SpritePack) {
  return `xizhou.desktop-pet.chains.${pack ?? `local-${count}`}`;
}

// Only base PNG slots have permanent row numbers. Extension pages can be reordered.
export function saveChains(key: string, chains: Chain[], clips: ChainClip[]) {
  const entries = chains.map(({ name, steps }) => ({ name, steps: steps.map(([row, ms]) => {
    const clip = clips[row];
    return [clip.tag ?? clip.name, ms];
  }) }));
  if (entries.length) localStorage.setItem(key, JSON.stringify(entries));
  else localStorage.removeItem(key);
}

export function loadChains(key: string, clips: ChainClip[]): { chains: Chain[]; warning?: string } {
  const chains: Chain[] = [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { chains };
    if (raw.length > 32768) throw Error();
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries) || entries.length > maxChains) throw Error();
    const rows = new Map(clips.map(c => [c.tag ?? c.name, c.row]));
    for (const entry of entries) {
      if (typeof entry?.name !== "string" || !entry.name.trim() || entry.name.length > maxName ||
        chains.some(c => c.name === entry.name) || !Array.isArray(entry.steps) || !entry.steps.length || entry.steps.length > maxSteps) continue;
      const steps: number[][] = [];
      for (const step of entry.steps) {
        if (!Array.isArray(step) || step.length !== 2) break;
        const row = rows.get(step[0]);
        const ms = step[1];
        if (row === undefined || !Number.isInteger(ms) || ms < 0 || ms > 60_000) break;
        steps.push([row, ms]);
      }
      if (steps.length === entry.steps.length) chains.push({ name: entry.name, steps });
    }
    if (chains.length !== entries.length) return { chains, warning: "部分动作链已失效，重新保存时将移除。" };
    return { chains };
  } catch {
    return { chains, warning: "无法读取动作链，请重新打开。重新保存会替换原记录。" };
  }
}
