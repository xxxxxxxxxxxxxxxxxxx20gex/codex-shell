import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ArrowLeft, Check, Copy, Download, Import, LayoutList, Pencil, Play, Plus, Redo2, RotateCcw, Square, Trash2, Undo2, X } from "lucide-react";
import { CompactIconButton } from "../../../shared/CompactIconButton";
import { open } from "@tauri-apps/plugin-dialog";
import type { PluginPageProps, WorkspacePhase } from "@xizhou/plugin-api";
import { Library, Sparkles } from "lucide-react";
import { DesignChat } from "./DesignChat";
import { errorMessage } from "../../../shared/errors";
import { useDropPaths } from "../../../shared/useDropPaths";
import type { PetState } from "../petController";
import type { Sprite } from "../sprite";
import { phases } from "../petRules";
import { maxFlows, maxSteps, sequence, start, triggers, validateFlow, validatePlan, type Flow, type Plan, type Step } from "./graph";
import { library, sheet, type Motion } from "./library";
import { initialPlan, openTemplate, templates } from "./templates";
import { portable, readPlan, references, savePlan, unpack } from "./plans";
import { arrange, create, insert, link, remove, type Link } from "./edit";
import { Canvas, Poster, Stage } from "./Canvas";
import { stageDog } from "../whiteDog";
import { Inspector } from "./Inspector";
import { Palette, type Drop } from "./Palette";
import { Performance, type Run } from "./Performance";
import "./workshop.css";

type Props = Pick<PluginPageProps, "askAgent" | "renderModelPicker"> & { visible: boolean; pet: PetState; close: () => void; template?: Flow; sprite?: Sprite };
export default function Workshop(props: Props) {
  return <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;
}
type Snapshot = { plan: Plan; index: number };
function Editor({ visible, pet, close, askAgent, renderModelPicker, template, sprite }: Props) {
  const graph = useReactFlow();
  const fitAfterEdit = useRef(false);
  const root = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const flowName = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState(templates);
  const [active, setActive] = useState<Plan>();
  const [index, choose] = useState(0);
  const [selected, select] = useState<string>();
  const [drop, highlight] = useState<string>();
  const [run, play] = useState<Run & { singleNode: boolean }>();
  const [base, setBase] = useState<Awaited<ReturnType<typeof stageDog>>>();
  const [phase, simulate] = useState<WorkspacePhase>("idle");
  const [playing, focus] = useState<string>();
  const [detail, inspect] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [designing, design] = useState(true);
  const [libraryOpen, showLibrary] = useState(false);
  const designButton = useRef<HTMLButtonElement>(null);
  const [saved, setSaved] = useState(plan);
  const dirty = plan !== saved;
  const [message, status] = useState("");
  const [error, fail] = useState("");
  const [confirm, ask] = useState<"离开" | "恢复默认" | "删除工作流" | "导出分享" | "载入方案" | "替换触发">();
  const history = useRef<{undo: Snapshot[]; redo: Snapshot[]}>({ undo: [], redo: [] });
  const request = useRef<AbortController | null>(null);
  const flow = plan.flows[index];
  const node = flow.steps.find(s => s.id === selected);
  const items = useMemo(() => library(pet.clips, plan.media, sprite), [pet.clips, plan.media, sprite]);
  const event = start(flow);
  const conflict = plan.flows.find(f => f !== flow && f.enabled && start(f).event === event.event &&
    (event.event !== "clock" || start(f).time === event.time));
  const used = useMemo(() => references(plan), [plan]);
  const item = detail && items.get(detail);
  const usage = item ? [...used.get(item.id) ?? []] : [];
  const nodeRun = run?.singleNode ? run : undefined;
  const panelRun = run?.singleNode ? undefined : run;
  // A hidden canvas still has its old dimensions. Let ResizeObserver measure it
  // on return before framing a new AI edit; ordinary navigation preserves zoom.
  useEffect(() => {
    if (!visible || !fitAfterEdit.current) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        fitAfterEdit.current = false;
        void graph.fitView({ maxZoom: 1 });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, flow, graph]);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    if (sprite?.pack) setBase(sprite);
    else void stageDog(controller.signal).then(value => { if (live) setBase(value); }, e => {
      if (live) fail(`组合动作预览不可用：${errorMessage(e)}`);
    });
    return () => { live = false; controller.abort(); };
  }, [sprite]);
  useEffect(() => {
    let live = true;
    void Promise.all([readPlan("draft"), readPlan("active")]).then(([draft, applied]) => {
      if (!live) return;
      setActive(applied);
      const current = draft ?? applied ?? initialPlan();
      setPlan(current); setSaved(current);
      if (template) {
        const next = openTemplate(current, template);
        if (next.plan !== current) history.current.undo.push({ plan: current, index: 0 });
        setPlan(next.plan);
        choose(next.index);
        select(start(next.plan.flows[next.index]).id);
      }
    }).catch(reason => { if (live) fail(errorMessage(reason)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; request.current?.abort(); };
  }, [template]);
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
    setPlan(next); end(); fail(""); status("");
  }
  function restore(key: "undo" | "redo") {
    const previous = history.current[key].pop();
    if (!previous) return;
    history.current[key === "undo" ? "redo" : "undo"].push({plan, index});
    switchFlow(previous.index); setPlan(previous.plan); status("");
  }
  function update(next: Flow) {
    edit({ ...plan, flows: plan.flows.map((f, i) => i === index ? next : f) });
  }
  function change(s: Step) { update({ ...flow, steps: flow.steps.map(prev => prev.id === s.id ? s : prev) }); }
  function connect(edge: Link, target?: string) {
    try { update(link(flow, edge, target)); } catch (e) { fail(errorMessage(e)); }
  }
  function replace(id: string, action: string) {
    const target = flow.steps.find(s => s.id === id);
    if (target?.kind !== "play") return;
    if (target.action !== action) change({ ...target, action, hold: undefined });
    else end();
    select(id); inspect(undefined);
  }
  function add(value: string | Step, point?: Drop) {
    showLibrary(false);
    if (point?.replace && typeof value === "string") return replace(point.replace, value);
    if (flow.steps.length >= maxSteps) return fail(`每条工作流最多 ${maxSteps} 个节点`);
    const origin = node ?? flow.steps[flow.steps.length - 1];
    let edge: Link | undefined;
    let pos = { x: origin.x + 208, y: origin.y };
    if (point) {
      const id = point.edge;
      if (id) edge = { id: id.split(":")[0], port: id.endsWith(":alt") ? "alt" : "next" };
      pos = graph.screenToFlowPosition(point);
      pos.x -= 80; pos.y -= 38;
    } else edge = { id: origin.id, port: "next" };
    const next = typeof value === "string" ? create(value, pos.x, pos.y) : { ...value, id: crypto.randomUUID(), next: undefined, ...pos };
    if ("alt" in next) delete next.alt;
    try {
      update(insert(flow, next, edge)); select(next.id); inspect(undefined);
    } catch (e) { fail(errorMessage(e)); }
  }
  function erase() {
    if (!node || node.kind === "start") return;
    root.current?.focus({ preventScroll: true });
    update(remove(flow, node)); select(undefined);
  }
  function preview(target: Flow, mode: "flow" | "library" | "node") {
    try {
      validateFlow(target, true);
      fail(""); status("");
      if (mode !== "library") inspect(undefined);
      const event = start(target).event;
      if (phases.some(p => p === event)) simulate(event as WorkspacePhase);
      play({ flow: target, library: items, base, singleNode: mode === "node" });
    } catch (e) { fail(errorMessage(e)); }
  }
  function inspectAction(m: Motion) {
    showLibrary(false);
    inspect(m.id);
    preview(sequence("试播", "click", [m.id]), "library");
  }
  function previewNode(step: Step) {
    if (step.kind !== "play") return;
    select(step.id);
    const solo = sequence("试播动作", "click", [step.action]);
    solo.steps[1] = { ...step, id: solo.steps[1].id, next: undefined };
    preview(solo, "node");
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
  useDropPaths(root, paths => importGifs(false, paths), fail);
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
      setSaved(plan);
      if (enable) { await savePlan("active", plan); setActive(plan); }
      status(enable ? pet.mode === "off" ? "已启用，请选择桌宠显示位置" : "已启用方案" : "草稿已保存");
    });
  }
  function confirmAction() {
    ask(undefined);
    if (confirm === "替换触发") edit({ ...plan, flows: plan.flows.map(f =>
      f === conflict ? { ...f, enabled: false } : f === flow ? { ...f, enabled: true } : f) });
    if (confirm === "离开") close();
    if (confirm === "载入方案") input.current?.click();
    if (confirm === "删除工作流") {
      const flows = plan.flows.filter((_,i) => i !== index);
      edit({ ...plan, flows });
      switchFlow(Math.min(index, flows.length - 1));
    }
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
  function closeTools() {
    end(); select(undefined);
    root.current?.querySelector<HTMLElement>(".react-flow__node.selected")?.focus({ preventScroll: true });
  }
  const copied = useRef<Step | null>(null);
  function keys(e: KeyboardEvent) {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirm) ask(undefined);
      else if (libraryOpen) showLibrary(false);
      else if (run || detail) { end(); inspect(undefined); }
      else if (selected) closeTools();
      else if (!busy) exit();
      return;
    }
    if (busy || confirm) return;
    if (e.ctrlKey && e.key.toLowerCase() === "s") { e.preventDefault(); save(false); return; }
    if (e.ctrlKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      if (search.current?.getClientRects().length) search.current.select();
      else {
        showLibrary(true);
        requestAnimationFrame(() => search.current?.select());
      }
      return;
    }
    const target = e.target as Element;
    if (e.key === "Tab" && !e.shiftKey && target.matches(".react-flow__node.selected")) {
      const tools = root.current?.querySelector<HTMLElement>(".pw-actions button:enabled");
      if (tools) { e.preventDefault(); tools.focus({ preventScroll: true }); }
      return;
    }
    if (target.closest("input,select,textarea,[contenteditable=true],.pw-design")) return;
    if (e.key === "Delete" && !detail && !panelRun) {
      const focused = target.closest<HTMLElement>(".react-flow__node");
      if (focused && focused.dataset.id !== selected) return;
      e.preventDefault(); erase(); return;
    }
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
  return <section className="pw" ref={root} tabIndex={-1} aria-label="桌宠工坊" onKeyDown={keys}>
    <div className="pw-editor" inert={busy || !!confirm}>
      <div className="pw-bar">
        <button onClick={exit}><ArrowLeft />桌宠</button>
        <input className="pw-name" aria-label="方案名称" maxLength={32} value={plan.name} onChange={e => edit({...plan, name:e.target.value})} />
        <CompactIconButton label="导入方案" icon={<Import />} onClick={() => dirty ? ask("载入方案") : input.current?.click()} />
        <input ref={input} type="file" hidden accept=".json" onChange={e => {
          const file = e.target.files?.[0]; e.target.value = "";
          if (file) void task(async signal => {
            const imported = await unpack(file, pet.clips, signal);
            history.current = {undo:[], redo:[]}; setPlan(imported); switchFlow(0); status("已载入，尚未启用");
          });
        }} />
        <CompactIconButton label="导出分享" icon={<Download />} onClick={() => ask("导出分享")} />
        <button disabled={!active} aria-label="恢复默认" title="恢复默认" onClick={() => ask("恢复默认")}><RotateCcw /><span>恢复默认</span></button>
        <p className="pw-space" role="status">{busy ? "处理中…" : message || (dirty ? "未保存" : active ? `使用中：${active.name}` : "默认行为")}</p>
        <button className="pw-play" aria-label={panelRun ? "停止" : "试播工作流"} title={panelRun ? "停止" : "试播工作流"} onClick={() => panelRun ? end() : preview(flow, "flow")}>
          {panelRun ? <><Square /><span>停止</span></> : <><Play /><span>试播工作流</span></>}
        </button>
        <button title="保存草稿 (Ctrl+S)" onClick={() => save(false)}>保存草稿</button>
        <button className="pet-apply" onClick={() => save(true)}><Check />启用方案</button>
      </div>
      <div className="pw-bar">
        <button className="pw-library-toggle" aria-expanded={libraryOpen} aria-label="动作库" title="动作库" onClick={() => showLibrary(!libraryOpen)}><Library /></button>
        <select aria-label="选择工作流" value={index} onChange={e => switchFlow(Number(e.target.value))}>
          {plan.flows.map((f,i) => <option key={i} value={i}>{f.name}{f.enabled ? "" : " · 停用"}</option>)}
        </select>
        <CompactIconButton label="重命名工作流" icon={<Pencil />} onClick={() => {
          end(); inspect(undefined); select(start(flow).id);
          requestAnimationFrame(() => flowName.current?.select());
        }} />
        <CompactIconButton label="新建工作流" icon={<Plus />} disabled={plan.flows.length >= maxFlows} onClick={() => {
          const unbound = (Object.keys(triggers) as (keyof typeof triggers)[]).find(event => !plan.flows.some(f => f.enabled && start(f).event === event));
          edit({...plan, flows:[...plan.flows, sequence("新工作流", unbound ?? "clock", [])]}, plan.flows.length); select("s");
        }} />
        <CompactIconButton label="复制工作流" icon={<Copy />} disabled={plan.flows.length >= maxFlows} onClick={() => edit({ ...plan,
          flows:[...plan.flows, {...flow, template:undefined, name: flow.name.slice(0,28) + " 副本", enabled:false}] }, plan.flows.length)} />
        <CompactIconButton label="删除工作流" icon={<Trash2 />} disabled={plan.flows.length < 2} onClick={() => ask("删除工作流")} />
        <label><input type="checkbox" role="switch" checked={flow.enabled} onChange={e => {
          if (e.target.checked && conflict) ask("替换触发");
          else update({...flow, enabled:e.target.checked});
        }} />参与调度</label>
        <label>优先级<select value={flow.priority} onChange={e => update({...flow, priority:Number(e.target.value)})}>
          {Array.from({length:11}, (_,i) => <option key={i}>{i}</option>)}
        </select></label>
        <span className="pw-space" />
        {askAgent && <button ref={designButton} aria-expanded={designing} onClick={() => design(!designing)}><Sparkles />AI 编排</button>}
        <CompactIconButton label="撤销" title="撤销 (Ctrl+Z)" icon={<Undo2 />} disabled={!history.current.undo.length} onClick={() => restore("undo")} />
        <CompactIconButton label="重做" title="重做 (Ctrl+Y)" icon={<Redo2 />} disabled={!history.current.redo.length} onClick={() => restore("redo")} />
        <CompactIconButton label="自动排列" icon={<LayoutList />} onClick={() => { update(arrange(flow)); requestAnimationFrame(() => graph.fitView({maxZoom:1})); }} />
      </div>
      <Stage.Provider value={base}><div className="pw-body" data-library={libraryOpen}>
        {error && <p role="alert" className="pw-error">{error}<CompactIconButton label="关闭提示" icon={<X />} onClick={() => fail("")} /></p>}
        <Palette searchRef={search} items={items} used={used} add={add} choose={folder => importGifs(folder)} inspect={inspectAction} highlight={highlight} />
        <Canvas key={index} flow={flow} items={items} selected={selected} active={nodeRun ? selected : item ? undefined : playing} drop={drop} change={change} connect={connect} preview={previewNode}
          select={id => { end(); select(id); inspect(undefined); }}>
          {!panelRun && !item && node && <Inspector key={node.id} step={node} flow={flow} nameRef={flowName} items={items}
            close={closeTools} preview={() => nodeRun ? end() : previewNode(node)}
            rename={name => update({...flow,name})} change={change} connect={connect} remove={erase} copy={() => add(node)}>
            {nodeRun && visible && <Performance run={nodeRun} phase={phase} end={end} />}
          </Inspector>}
          {(panelRun || item) && <div className="pw-dock" role="group" aria-label="试播预览">
            <div className="pw-screen">{visible && (panelRun ? <Performance run={panelRun} phase={phase} end={end} focus={focus} /> : item && <Poster item={item} />)}</div>
            {item ? <div className="pw-dock-actions">
              <div className="pw-row"><strong title={item.label}>{item.label}</strong>
                {usage.length ? <select aria-label="查看引用工作流" value="" onChange={e => switchFlow(Number(e.target.value))}>
                  <option value="" disabled>已编排 · {usage.length}</option>
                  {usage.map(i => <option key={i} value={i}>{plan.flows[i].name}</option>)}
                </select> : <small>未编排</small>}
              </div>
              <div className="pw-row"><CompactIconButton label="重新播放" icon={<Play />} onClick={() => inspectAction(item)} />
                <button onClick={() => add(item.id)}><Plus />{node ? "插到选中节点后" : "添加到画布"}</button>
                {node?.kind === "play" && <button onClick={() => replace(node.id,item.id)}>替换选中动作</button>}
              </div>
            </div> : <label>模拟状态<select value={phase} onChange={e => simulate(e.target.value as WorkspacePhase)}>
              {phases.map(p => <option key={p} value={p}>{triggers[p]}</option>)}
            </select></label>}
            <CompactIconButton label="关闭预览" icon={<X />} onClick={() => { end(); inspect(undefined); }} />
          </div>}
        </Canvas>
        {askAgent && designing && <DesignChat ask={askAgent} renderModelPicker={visible ? renderModelPicker : undefined} plan={plan} index={index} selected={selected} items={items}
          blocked={busy || !!confirm} close={() => { design(false); designButton.current?.focus(); }} apply={(next, playNow) => {
            inspect(undefined); select(undefined);
            if (next !== flow) {
              fitAfterEdit.current = true;
              update(next);
            }
            if (playNow) preview(next, "flow");
          }} />}
      </div></Stage.Provider>
    </div>
    {confirm && <div className="pw-confirm"><div>
      <strong>{{"替换触发":`「${triggers[event.event]}」已绑定「${conflict?.name}」。停用它并改用「${flow.name}」？`,
        "离开":"放弃未保存的更改？", "载入方案":"载入后会替换未保存的编辑。", "删除工作流":`删除「${flow.name}」？`,
        "导出分享":"文件包含引用的本地 GIF。请确认可以分享这些素材。", "恢复默认":"停用自定义工作流，保留已保存的草稿？"}[confirm]}</strong>
      <div className="pw-row"><button autoFocus onClick={() => ask(undefined)}>取消</button><button className="pet-apply" onClick={confirmAction}>确认{confirm}</button></div>
    </div></div>}
  </section>;
}
