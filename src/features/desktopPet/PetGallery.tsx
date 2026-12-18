import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { groupOf, curated } from "./petCatalog";
import { PetImage } from "./PetImage";
import { actions, clipLabel, type Action, type Clip } from "./petRules";

const pageSize = 24;
type GalleryProps = { clips: Clip[]; selected: string[]; choose: (id: string) => void; disabled: boolean; label: string };

export function PetGallery({clips, selected, choose, disabled, label}: GalleryProps) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(0);
  const categories = [...new Set(clips.map(c => groupOf(c)[1]))];
  if (category && category !== "精选" && !categories.includes(category)) {
    setCategory("");
    setPage(0);
  }
  const keyword = search.trim().toLowerCase();
  const filtered = clips.filter(c => {
    const [role, scene] = groupOf(c);
    return (!category || (category === "精选" ? c.tag && curated.has(c.tag) : category === scene)) &&
      `${role} ${scene} ${clipLabel(c)} ${c.tag ?? ""}`.toLowerCase().includes(keyword);
  });
  const pages = Math.ceil(filtered.length / pageSize);
  const index = Math.max(0,Math.min(page,pages-1));
  return <div className="pet-browser">
    <div className="pet-filters">
      <input aria-label="搜索表情" type="search" value={search} placeholder="搜索表情" onChange={e=>{setSearch(e.target.value);setPage(0);}} />
      <select aria-label="场景分类" value={category} onChange={e=>{setCategory(e.target.value);setPage(0);}}>
        <option value="">全部场景</option><option>精选</option>{categories.map(s=><option key={s}>{s}</option>)}
      </select>
      {pages>1 && <div className="pet-pager">
        <button disabled={!index} title="上一页" aria-label="上一页" onClick={()=>setPage(index-1)}><ChevronLeft /></button>
        <span aria-live="polite">{index+1} / {pages}</span>
        <button disabled={index+1>=pages} title="下一页" aria-label="下一页" onClick={()=>setPage(index+1)}><ChevronRight /></button>
      </div>}
    </div>
    <div className="pet-gallery" role="group" aria-label={label}>
      {!filtered.length && <p>没有匹配的表情</p>}
      {filtered.slice(index*pageSize,(index+1)*pageSize).map(c => <button key={c.name} title={c.label ?? c.name}
        aria-pressed={selected.includes(c.name)} data-custom={!!c.label} disabled={disabled} onClick={() => choose(c.name)}>
        <PetImage clip={c} poster /><span>{clipLabel(c)}</span>
      </button>)}
    </div>
  </div>;
}

type PickerProps = { clips: Clip[]; action?: Action; title?: string; role: string; value: string[]; reserved: number; onCancel: () => void; onSave: (names: string[] | undefined) => void };

export function PetPicker({clips, action, title: heading, role, value, reserved, onCancel, onSave}: PickerProps) {
  const modal = useRef<HTMLDialogElement>(null);
  const [selected,setSelected] = useState(value);
  const [preview,setPreview] = useState(value[0]);
  const active = clips.find(c => c.name === preview);
  const title = action ? actions[action][0] : heading ?? "时段表情";
  useLayoutEffect(() => {
    const dialog = modal.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll:true });
    };
  }, []);
  function choose(id: string) {
    setPreview(id);
    if (!action) setSelected([id]);
    else if (selected.includes(id)) setSelected(selected.filter(name => name !== id));
    else if (selected.length + reserved < 32) setSelected([...selected,id]);
  }
  return <dialog className="pet-picker" ref={modal} aria-label={title} onCancel={onCancel}>
    <div className="pet-row"><h2>{title}</h2>{action && <p>{role || "全部角色"} · 已选 {selected.length + reserved}/32{reserved > 0 && `（含其他角色 ${reserved} 个）`}</p>}</div>
    <div className="pet-collection">
      <figure className="pet-preview">{active ? <><PetImage clip={active} /><figcaption>{clipLabel(active)}</figcaption></> : <p>未选择</p>}</figure>
      <PetGallery clips={clips} selected={selected} choose={choose} disabled={false} label="选择动作表情" />
    </div>
    <footer>
      {action && <><button onClick={()=>onSave(undefined)}>跟随推荐</button><button onClick={()=>onSave([])}>不触发</button></>}
      <button onClick={onCancel}>取消</button>
      <button className="pet-apply" disabled={!selected.length || selected.length + reserved > 32} onClick={()=>{
        if (selected.length === value.length && selected.every(id => value.includes(id))) onCancel();
        else onSave(selected);
      }}>确定</button>
    </footer>
  </dialog>;
}
