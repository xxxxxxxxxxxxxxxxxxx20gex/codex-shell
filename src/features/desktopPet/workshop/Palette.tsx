import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, FolderInput, Import, Plus } from "lucide-react";
import { Poster } from "./Canvas";
import { controls, typeNames } from "./edit";
import type { Motion } from "./library";

export type Drop = { x: number; y: number; edge?: string; replace?: string };
function destination(e: PointerEvent, action: boolean): Drop | undefined {
  const x = e.clientX, y = e.clientY;
  const el = document.elementFromPoint(x, y);
  if (!el?.closest('.pw-canvas') || el.closest('.pw-zoom,.pw-inspector,.pw-dock,.react-flow__attribution')) return;
  const target = el.closest<HTMLElement>('.react-flow__node');
  if (target) return action && target.classList.contains('react-flow__node-play') ? { x, y, replace: target.dataset.id } : undefined;
  return { x, y, edge: el.closest('.react-flow__edge')?.getAttribute('data-id') ?? undefined };
}

type Props = { searchRef: React.Ref<HTMLInputElement>; items: Map<string, Motion>; used: Map<string, Set<number>>; choose: (folder: boolean) => void;
  add: (value: string, point?: Drop) => void; inspect: (m: Motion) => void; highlight: (id?: string) => void };
export function Palette({searchRef, items, used, choose, add, inspect, highlight}: Props) {
  const [query, search] = useState("");
  const [actor, setActor] = useState("");
  const [usage, setUsage] = useState("");
  const [page, paginate] = useState(0);
  const [ghost, setGhost] = useState<{x:number; y:number; label:string}>();
  const drag = useRef<{x:number; y:number; moved:boolean} | null>(null);
  useEffect(() => {
    function cancel(e: Event) {
      if (!drag.current || (e instanceof KeyboardEvent && e.key !== 'Escape')) return;
      e.preventDefault();
      drag.current = null; setGhost(undefined); highlight(undefined);
    }
    window.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', cancel, true); window.removeEventListener('blur', cancel); };
  }, [highlight]);
  const all = [...items.values()];
  const filtered = all.filter(m => (!actor || m.actor === actor) && (!usage || used.has(m.id) === (usage === "used")) &&
    `${m.actor} ${m.scene} ${m.label} ${m.clip?.tag ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(filtered.length / 18)), index = Math.min(page, pages - 1);
  function pointer(value: string, label: string) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button !== 0) return;
        drag.current = { x: e.clientX, y: e.clientY, moved:false };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || !drag.current) return;
        if (!drag.current.moved && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) <= 5) return;
        drag.current.moved = true;
        const drop = destination(e, items.has(value));
        highlight(drop?.replace ?? drop?.edge);
        const verb = !drop ? '取消' : drop.replace ? '替换' : drop.edge ? '插入' : '放置';
        setGhost({ x: e.clientX, y: e.clientY, label:`${verb} · ${label}` });
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || !drag.current) return;
        const { moved } = drag.current;
        drag.current = null;
        setGhost(undefined); highlight(undefined);
        if (!moved) return add(value);
        const drop = destination(e, items.has(value));
        if (drop) add(value, drop);
      },
      onLostPointerCapture() { drag.current = null; setGhost(undefined); highlight(undefined); },
      onClick(e: React.MouseEvent) { if (!e.detail) add(value); },
    };
  }
  return <aside className="pw-palette" aria-label="动作库">
    <div className="pw-row"><strong>动作库</strong><div>
      <button title="导入文件夹" aria-label="导入文件夹" onClick={() => choose(true)}><FolderInput /></button>
      <button title="导入 GIF" aria-label="导入 GIF" onClick={() => choose(false)}><Import /></button>
    </div></div>
    <input ref={searchRef} type="search" aria-label="搜索动作" placeholder="搜索动作或场景" title="搜索动作 (Ctrl+F)" value={query} onChange={e => { search(e.target.value); paginate(0); }} />
    <div className="pw-row">
      <select aria-label="动作角色" value={actor} onChange={e => { setActor(e.target.value); paginate(0); }}>
        <option value="">全部角色</option>{[...new Set(all.map(m => m.actor))].map(a => <option key={a}>{a}</option>)}
      </select>
      <select aria-label="工作流引用" value={usage} onChange={e => { setUsage(e.target.value); paginate(0); }}>
        <option value="">全部</option><option value="used">已编排</option><option value="free">未编排</option>
      </select>
    </div>
    <div className="pw-tiles" key={`${query}:${actor}:${usage}:${index}`}>
      {filtered.slice(index * 18, index * 18 + 18).map(m => <div key={m.id}>
        <button title={`添加${m.actor} · ${m.label}`} aria-label={`添加${m.label}`} {...pointer(m.id, m.label)}><Poster item={m} /><Plus className="pw-add-mark" aria-hidden="true" /></button>
        <button data-used={used.has(m.id)} title={`试播${m.actor} · ${m.label}`} aria-label={`查看${m.label}`} onClick={() => inspect(m)}>{m.label}</button>
      </div>)}
      {!filtered.length && <small>没有匹配的动作</small>}
    </div>
    <div className="pw-row"><button disabled={!index} aria-label="上一页动作" onClick={() => paginate(index-1)}><ChevronLeft /></button>
      <small>{index+1} / {pages} · {filtered.length} 个</small>
      <button disabled={index+1 === pages} aria-label="下一页动作" onClick={() => paginate(index+1)}><ChevronRight /></button>
    </div>
    <div className="pw-types">{controls.map(c => <button key={c} {...pointer(c, typeNames[c])}>{typeNames[c]}</button>)}</div>
    {ghost && <span className="pw-ghost" style={{left:ghost.x, top:ghost.y}}>{ghost.label}</span>}
  </aside>;
}
