import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ArrowLeft, Check, Copy, Download, Import, LayoutList, Play, Plus, Redo2, RotateCcw, Square, Trash2, Undo2, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import type { WorkspacePhase } from "@xizhou/plugin-api";
import { errorMessage } from "../../../shared/errors";
import { useDropPaths } from "../../../shared/useDropPaths";
import type { PetState } from "../petController";
import { phases } from "../petRules";
import { maxFlows, maxSteps, sequence, start, triggers, validateFlow, validatePlan, type Flow, type Plan, type Step } from "./graph";
import { library, sheet, type Motion } from "./library";
import { initialPlan, templates } from "./templates";
import { portable, readPlan, references, savePlan, unpack } from "./plans";
import { arrange, create, insert, link, remove, title, type Link } from "./edit";
import { Canvas, Stage } from "./Canvas";
import { stageDog } from "../whiteDog";
import { Inspector } from "./Inspector";
import { Palette } from "./Palette";
import { Performance, type Run } from "./Performance";
import "./workshop.css";

type Props = { pet: PetState; close: () => void };
export default function Workshop(props: Props) {
  return <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;
}
type Snapshot = { plan: Plan; index: number };
function Editor({ pet, close }: Props) {
  const graph = useReactFlow();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState(templates);
  const [active, setActive] = useState<Plan>();
  const [index, choose] = useState(0);
  const [selected, select] = useState<string>();
  const [run, play] = useState<Run>();
  const [base, setBase] = useState<Awaited<ReturnType<typeof stageDog>>>();
  const [phase, simulate] = useState<WorkspacePhase>("idle");
  const [playing, focus] = useState<string>();
  const [detail, inspect] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [dirty, mark] = useState(false);
  const [message, status] = useState("");
  const [error, fail] = useState("");
  const [confirm, ask] = useState<"离开" | "恢复默认" | "删除工作流" | "导出分享" | "载入方案">();
  const history = useRef<{undo: Snapshot[]; redo: Snapshot[]}>({ undo: [], redo: [] });
  const request = useRef<AbortController | null>(null);
  const flow = plan.flows[index];
  const node = flow.steps.find(s => s.id === selected);
  const items = useMemo(() => library(pet.clips, plan.media), [pet.clips, plan.media]);
  const used = useMemo(() => references(plan), [plan]);
  const item = detail && items.get(detail);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    void stageDog(controller.signal).then(value => { if (live) setBase(value); }, e => {
      if (live) fail(`组合动作预览不可用：${errorMessage(e)}`);
    });
    void Promise.all([readPlan("draft"), readPlan("active")]).then(([draft, applied]) => {
      if (!live) return;
      setActive(applied);
      setPlan(draft ?? applied ?? initialPlan());
    }).catch(reason => { if (live) fail(errorMessage(reason)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; controller.abort(); request.current?.abort(); };
  }, []);
  async function task(job: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); status(""); fail("");
    try { await job(controller.signal); }
    catch (e) { if (!controller.signal.aborted) fail(errorMessage(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  function end(reason?: string) { play(undefined); focus(undefined); if (reason) fail(reason); }
  function switchFlow(i: number) {
    choose(i); inspect(undefined); select(undefined); end(); fail("");
    requestAnimationFrame(() => graph.fitView({ maxZoom: 1 }));
  }
  function edit(next: Plan, i = index) {
    history.current.undo.push({ plan, index });
    if (history.current.undo.length > 30) history.current.undo.shift();
    history.current.redo = [];
    if (i !== index) switchFlow(i);
    setPlan(next); mark(true); end(); fail(""); status("");
  }
  function restore(key: "undo" | "redo") {
    const previous = history.current[key].pop();
    if (!previous) return;
    history.current[key === "undo" ? "redo" : "undo"].push({plan, index});
    switchFlow(previous.index); setPlan(previous.plan); mark(true); status("");
  }
  function update(next: Flow) {
    edit({ ...plan, flows: plan.flows.map((f, i) => i === index ? next : f) });
  }
  function change(s: Step) { update({ ...flow, steps: flow.steps.map(prev => prev.id === s.id ? s : prev) }); }
  function connect(edge: Link, target?: string) {
    try { update(link(flow, edge, target)); } catch (e) { fail(errorMessage(e)); }
  }
  function add(value: string | Step, point?: {x:number; y:number}) {
    if (flow.steps.length >= maxSteps) return fail(`每条工作流最多 ${maxSteps} 个节点`);
    const origin = node ?? flow.steps[flow.steps.length - 1];
    let edge: Link | undefined;
    let pos = { x: origin.x + 208, y: origin.y };
    if (point) {
      const el = document.elementFromPoint(point.x, point.y);
      if (!el?.closest(".pw-canvas")) return;
      const id = el.closest(".react-flow__edge")?.getAttribute("data-id");
      if (id) edge = { id: id.split(":")[0], port: id.endsWith(":alt") ? "alt" : "next" };
      pos = graph.screenToFlowPosition(point);
      pos.x -= 80; pos.y -= 38;
    } else edge = { id: origin.id, port: "next" };
    const next = typeof value === "string" ? create(value, pos.x, pos.y) : { ...value, id: crypto.randomUUID(), next: undefined, ...pos };
    if ("alt" in next) delete next.alt;
    try {
      update(insert(flow, next, edge)); select(next.id); inspect(undefined);
      if (!point) requestAnimationFrame(() => graph.fitView({maxZoom: 1}));
    } catch (e) { fail(errorMessage(e)); }
  }
  function erase() { if (node && node.kind !== "start") { update(remove(flow, node)); select(undefined); } }
  function preview(target: Flow, single = false) {
    try {
      validateFlow(target, true);
      fail(""); status("");
      if (!single) inspect(undefined);
      const event = start(target).event;
      if (phases.some(p => p === event)) simulate(event as WorkspacePhase);
      play({ flow: target, library: items, base });
    } catch (e) { fail(errorMessage(e)); }
  }
  function inspectAction(m: Motion) {
    select(undefined); inspect(m.id);
    preview(sequence("试播", "click", [m.id]), true);
  }
  function importGifs(folder: boolean, paths?: string[]) {
    void task(async signal => {
      const files = paths ?? (folder ? await open({directory:true}) : await open({multiple:true, filters:[{name:"GIF", extensions:["gif"]}]}));
      if (!files) return;
      const added = await pet.editLibrary(typeof files === "string" ? {type:"folder",path:files,selected:null} : {type:"import",paths:files});
      const count = added.length;
      if (!count) return status("素材已在库中");
      let failed = 0;
      for (const m of library(added, {}).values()) {
        if (!m.clip) continue;
        signal.throwIfAborted();
        try { await sheet(m, signal); } catch { failed++; }
      }
      if (failed) fail(`已导入 ${count} 个 GIF，其中 ${failed} 个无法转为动作，点击名称查看原因`);
      else status(`已加入 ${count} 个动作`);
    });
  }
  useDropPaths(dialog, paths => importGifs(false, paths), fail);
  function save(enable: boolean) {
    void task(async signal => {
      validatePlan(plan, enable);
      if (enable) {
        const checked = new Set<string>();
        for (const f of plan.flows) if (f.enabled) for (const s of f.steps) {
          if (s.kind !== "play" || checked.has(s.action)) continue;
          const m = items.get(s.action);
          if (!m) throw Error(`「${f.name}」缺少动作，请重新选择`);
          if (m.row === undefined) await sheet(m, signal);
          checked.add(s.action);
        }
      }
      await savePlan("draft", plan);
      mark(false);
      if (enable) { await savePlan("active", plan); setActive(plan); }
      status(enable ? pet.mode === "off" ? "已启用，请选择桌宠显示位置" : "已启用方案" : "草稿已保存");
    });
  }
  function confirmAction() {
    ask(undefined);
    if (confirm === "离开") close();
    if (confirm === "载入方案") input.current?.click();
    if (confirm === "删除工作流") edit({ ...plan, flows: plan.flows.filter((_,i) => i !== index) }, 0);
    if (confirm === "恢复默认") void task(async () => {
      await savePlan("active", null); setActive(undefined); status("已恢复默认行为，保留草稿");
    });
    if (confirm === "导出分享") void task(async () => {
      const blob = await portable(plan, items);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "xizhou-pet.json"; a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  function exit() { if (dirty) ask("离开"); else close(); }
  const copied = useRef<Step | null>(null);
  function keys(e: KeyboardEvent) {
    if (busy || confirm) return;
    if (e.ctrlKey && e.key.toLowerCase() === "s") { e.preventDefault(); save(false); return; }
    if ((e.target as Element).closest("input,select,textarea")) return;
    if (e.key === "Delete") erase();
    if (!e.ctrlKey) return;
    switch (e.key.toLowerCase()) {
      case "c": if (node && node.kind !== "start") copied.current = node; break;
      case "v": if (copied.current) add(copied.current); break;
      case "z": restore(e.shiftKey ? "redo" : "undo"); break;
      case "y": restore("redo"); break;
      default: return;
    }
    e.preventDefault();
  }
  return <dialog className="pw" ref={dialog} aria-label="桌宠工坊" onKeyDown={keys} onCancel={e => {
    e.preventDefault();
    if (confirm) ask(undefined);
    else if (run) end();
    else if (selected || detail) { select(undefined); inspect(undefined); }
    else if (!busy) exit();
  }}>
    <div className="pw-editor" inert={busy || !!confirm}>
      <div className="pw-bar">
        <button onClick={exit}><ArrowLeft />桌宠</button>
        <input aria-label="方案名称" maxLength={32} value={plan.name} onChange={e => edit({...plan, name:e.target.value})} />
        <button aria-label="导入方案" title="导入方案" onClick={() => dirty ? ask("载入方案") : input.current?.click()}><Import /></button>
        <input ref={input} type="file" hidden accept=".json" onChange={e => {
          const file = e.target.files?.[0]; e.target.value = "";
          if (file) void task(async signal => {
            const imported = await unpack(file, pet.clips, signal);
            history.current = {undo:[], redo:[]}; setPlan(imported); switchFlow(0); mark(true); status("已载入，尚未启用");
          });
        }} />
        <button title="导出分享" aria-label="导出分享" onClick={() => ask("导出分享")}><Download /></button>
        <button disabled={!active} onClick={() => ask("恢复默认")}><RotateCcw />恢复默认</button>
        <span className="pw-space" />
        <button onClick={() => run ? end() : preview(flow)}>{run ? <><Square />停止</> : <><Play />试播</>}</button>
        <button onClick={() => save(false)}>保存草稿</button>
        <button className="pet-apply" onClick={() => save(true)}><Check />启用方案</button>
      </div>
      <div className="pw-bar">
        <select aria-label="选择工作流" value={index} onChange={e => switchFlow(Number(e.target.value))}>
          {plan.flows.map((f,i) => <option key={i} value={i}>{f.name}{f.enabled ? "" : " · 停用"}</option>)}
        </select>
        <button aria-label="新建工作流" title="新建工作流" disabled={plan.flows.length >= maxFlows} onClick={() => {
          const unbound = (Object.keys(triggers) as (keyof typeof triggers)[]).find(event => !plan.flows.some(f => f.enabled && start(f).event === event));
          edit({...plan, flows:[...plan.flows, sequence("新工作流", unbound ?? "clock", [])]}, plan.flows.length); select("s");
        }}><Plus /></button>
        <button aria-label="复制工作流" title="复制工作流" disabled={plan.flows.length >= maxFlows} onClick={() => edit({ ...plan,
          flows:[...plan.flows, {...flow, name: flow.name.slice(0,28) + " 副本", enabled:false}] }, plan.flows.length)}><Copy /></button>
        <button aria-label="删除工作流" title="删除工作流" disabled={plan.flows.length < 2} onClick={() => ask("删除工作流")}><Trash2 /></button>
        <label><input type="checkbox" checked={flow.enabled} onChange={e => update({...flow, enabled:e.target.checked})} />参与</label>
        <label>优先级<select value={flow.priority} onChange={e => update({...flow, priority:Number(e.target.value)})}>
          {Array.from({length:11}, (_,i) => <option key={i}>{i}</option>)}
        </select></label>
        <span className="pw-space" />
        <button title="撤销" aria-label="撤销" disabled={!history.current.undo.length} onClick={() => restore("undo")}><Undo2 /></button>
        <button title="重做" aria-label="重做" disabled={!history.current.redo.length} onClick={() => restore("redo")}><Redo2 /></button>
        <button title="自动排列" aria-label="自动排列" onClick={() => { update(arrange(flow)); requestAnimationFrame(() => graph.fitView({maxZoom:1})); }}><LayoutList /></button>
      </div>
      <Stage.Provider value={base}><div className="pw-body">
        <Palette items={items} used={used} add={add} choose={folder => importGifs(folder)} inspect={inspectAction} />
        <Canvas key={index} flow={flow} items={items} selected={selected} active={playing} change={change} connect={connect}
          select={id => { select(id); inspect(undefined); }} />
        {!run && node && <Inspector step={node} flow={flow} items={items} close={() => select(undefined)}
          change={change} connect={connect} remove={erase} copy={() => add(node)} />}
        {(run || item) && <aside className="pw-inspector">
          <div className="pw-row"><strong>{item ? item.label : "试播"}</strong><button aria-label="关闭预览" onClick={() => { end(); inspect(undefined); }}><X /></button></div>
          {run && <div className="pw-screen"><Performance run={run} phase={phase} end={end} focus={focus} /></div>}
          {!item && <label>模拟状态<select value={phase} onChange={e => simulate(e.target.value as WorkspacePhase)}>
            {phases.map(p => <option key={p} value={p}>{triggers[p]}</option>)}
          </select></label>}
          {item && <><button onClick={() => inspectAction(item)}><Play />重新播放</button>
            <small>{used.has(item.id) ? "已编排" : "未编排"}</small>
            {[...used.get(item.id) ?? []].map(i => <button key={i} onClick={() => switchFlow(i)}>{plan.flows[i].name}</button>)}
          </>}
        </aside>}
      </div></Stage.Provider>
      <div className="pw-bar">
        <input aria-label="工作流名称" maxLength={32} value={flow.name} onChange={e => update({...flow,name:e.target.value})} />
        <select aria-label="选择节点" value={selected ?? ""} onChange={e => { select(e.target.value || undefined); inspect(undefined); }}>
          <option value="">选择节点</option>{flow.steps.map((s,i) => <option key={s.id} value={s.id}>{i} · {title(s, items)}</option>)}
        </select>
        <span className="pw-space" />
        {error ? <p role="alert">{error}</p> : <p role="status">{busy ? "处理中…" : message || (dirty ? "未保存" : active ? `使用中：${active.name}` : "默认行为")}</p>}
      </div>
    </div>
    {confirm && <div className="pw-confirm"><div>
      <strong>{{"离开":"放弃未保存的更改？", "载入方案":"载入后会替换未保存的编辑。", "删除工作流":`删除「${flow.name}」？`,
        "导出分享":"文件包含引用的本地 GIF。请确认可以分享这些素材。", "恢复默认":"停用自定义工作流，保留已保存的草稿？"}[confirm]}</strong>
      <div className="pw-row"><button autoFocus onClick={() => ask(undefined)}>取消</button><button className="pet-apply" onClick={confirmAction}>确认{confirm}</button></div>
    </div></div>}
  </dialog>;
}
