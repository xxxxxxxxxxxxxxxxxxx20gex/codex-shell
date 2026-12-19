import type { Clip } from "../petRules";

type Chain = { name: string; steps: number[][] };
const maxSteps = 16, maxChains = 8, maxName = 16;

// Pre-workshop records are read-only. Resolve extension tags, not historical atlas positions.
export function legacyChains(group: string, clips: (Clip & { row: number })[]): { chains: Chain[]; warning?: string } {
  const chains: Chain[] = [];
  try {
    const raw = localStorage.getItem(`xizhou.desktop-pet.chains.${group}`);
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
    if (chains.length !== entries.length) return { chains, warning: "部分旧动作链缺少素材或格式无效，原记录已保留。" };
    return { chains };
  } catch {
    return { chains, warning: "无法读取旧动作链，原记录已保留。" };
  }
}
