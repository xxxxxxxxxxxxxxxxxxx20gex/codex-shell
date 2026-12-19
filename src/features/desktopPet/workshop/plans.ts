import { curated } from "../petCatalog";
import { petRecord } from "../useSprite";
import { validatePlan, type Plan } from "./graph";
import { library, sheet, source, type Motion } from "./library";
import type { Clip } from "../petRules";

const signalName = "xizhou.desktop-pet.workflows";
const limit = 48 * 1024 * 1024;

export async function readPlan(slot: "draft" | "active") {
  if (!window.indexedDB) return;
  const plan = await petRecord<Plan>(`workflow:${slot}`);
  if (plan) validatePlan(plan, slot === "active");
  return plan;
}

export async function savePlan(slot: "draft" | "active", plan: Plan | null) {
  if (plan) validatePlan(plan, slot === "active");
  await petRecord(`workflow:${slot}`, plan);
  if (slot !== "active") return;
  const channel = new BroadcastChannel(signalName);
  channel.postMessage("update");
  channel.close();
}

export function watchPlan(onChange: (plan?: Plan) => void) {
  if (!window.indexedDB) return;
  let revision = 0;
  const channel = new BroadcastChannel(signalName);
  function load() {
    const current = ++revision;
    void readPlan("active").then(plan => { if (current === revision) onChange(plan); }, () => {
      if (current === revision) onChange(undefined);
    });
  }
  channel.onmessage = load;
  load();
  return () => { revision++; channel.close(); };
}

async function assetId(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "asset:" + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

export function references(plan: Plan) {
  const used = new Map<string, Set<number>>();
  plan.flows.forEach((flow, index) => {
    for (const step of flow.steps) if (step.kind === "play") {
      const list = used.get(step.action) ?? new Set();
      list.add(index);
      used.set(step.action, list);
    }
  });
  return used;
}

// Portable copies never resolve custom:1 against a different computer's library.
export async function portable(plan: Plan, items: Map<string, Motion>) {
  validatePlan(plan);
  const copy: Plan = { ...plan, media: {}, flows: structuredClone(plan.flows) };
  let size = 0;
  for (const id of references(plan).keys()) {
    const item = items.get(id);
    if (!item) throw Error("请先替换缺失的动作");
    if (item.local) throw Error("本地精灵图仅限本机使用，请先替换对应动作再分享");
    if (item.row !== undefined || (item.clip && curated.has(item.clip.name))) continue;
    const bytes = new Uint8Array(await (await source(item)).arrayBuffer());
    const key = await assetId(bytes);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    copy.media[key] = { gif: btoa(binary), label: item.label };
    size += copy.media[key].gif.length;
    if (size > limit) throw Error("方案超过 48 MiB，请减少外部动作");
    for (const flow of copy.flows) for (const s of flow.steps) if (s.kind === "play" && s.action === id) s.action = key;
  }
  const blob = new Blob([JSON.stringify(copy)], { type: "application/json" });
  if (blob.size > limit) throw Error("方案超过 48 MiB，请减少外部动作");
  return blob;
}

export async function unpack(file: Blob, clips: Clip[], signal: AbortSignal) {
  if (file.size > limit) throw Error("方案不能超过 48 MiB");
  const plan: unknown = JSON.parse(await file.text());
  validatePlan(plan);
  const items = library(clips, plan.media);
  const used = references(plan);
  for (const id of used.keys()) {
    const item = items.get(id);
    if (!item || (item.clip && !curated.has(item.clip.name))) throw Error("方案缺少动作，请在原设备重新导出");
  }
  for (const id of Object.keys(plan.media)) {
    signal.throwIfAborted();
    const item = items.get(id)!;
    if (!used.has(id) || await assetId(new Uint8Array(await (await source(item)).arrayBuffer())) !== id) throw Error("方案素材校验失败");
    await sheet(item, signal);
  }
  return plan;
}
