import { lazy, Suspense, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { ArrowLeft, ChevronRight, FolderOpen, Import, Pencil, Plus, Trash2, Workflow } from "lucide-react";
import type { PluginPageProps } from "@xizhou/plugin-api";
import { errorMessage } from "../../shared/errors";
import { useDropPaths } from "../../shared/useDropPaths";
import { petModes, type PetState } from "./petController";
import { actionKeys, actions, clipLabel, defaultRules, editBinding, isMealPreset, poolsFor, withoutClip, type Action, type Clip, type PetRules } from "./petRules";
import { curated, groupOf } from "./petCatalog";
import { PetGallery, PetPicker } from "./PetGallery";
import { PetImage } from "./PetImage";
import { SpriteStudio } from "./SpriteStudio";
import { PetContext } from "./petContext";
import type { Flow } from "./workshop/graph";
import "./PetPage.css";

const Workshop = lazy(() => import("./workshop/Workshop"));

export default function PetPage({ onClose, askAgent, renderModelPicker, active = true, setRetained }: PluginPageProps): ReactElement {
  const { pet, sprites, setManaging } = useContext(PetContext)!;
  useEffect(() => {
    setManaging(true);
    return () => setManaging(false);
  }, [setManaging]);
  const inspect = pet?.inspectPack;
  const ready = pet && !pet.busy && !pet.error && pet.count !== 0 && !pet.clips.length;
  useEffect(() => { if (ready) inspect?.(); }, [inspect, ready]);
  const page = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [status, setStatus] = useState("");
  const [folder, setFolder] = useState(false);
  const [studio, setStudio] = useState<boolean>();
  const [offset, setOffset] = useState(0);
  const [workshop, setWorkshop] = useState<{ template?: Flow }>();
  const opener = useRef<HTMLElement | null>(null);
  function enterWorkshop(template?: Flow) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setWorkshop({ template });
  }
  useLayoutEffect(() => {
    if (!workshop) {
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
      return;
    }
    setRetained?.(true);
    return () => setRetained?.(false);
  }, [workshop, setRetained]);
  const editingSprite = studio ?? !!sprites.active;
  function switchView(sprite: boolean) {
    // Keep the visible switch anchored even when the new panel is shorter than the viewport.
    setOffset(page.current?.scrollTop ?? 0);
    setStudio(sprite);
    setFolder(false);
  }
  const available = pet && !pet.busy && (pet.count === 0 || pet.clips.length > 0);
  async function importGifs(paths: string[]) {
    if (!available || !paths.length) return;
    setError("");
    setStatus("");
    page.current?.scrollTo({ top: 0 });
    try {
      await pet.editLibrary({ type: "import", paths });
    } catch (reason) { setError(errorMessage(reason)); }
  }
  useDropPaths(page, paths => {
    if (workshop) return;
    if (editingSprite) setError("请通过「制作与导入」选择 GIF 或 PNG 文件");
    else void importGifs(paths);
  }, setError);
  async function choose() {
    setPicking(true);
    try {
      const paths = await open({ multiple: true, filters: [{ name: "GIF", extensions: ["gif"] }] });
      if (paths) await importGifs(paths);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setPicking(false); }
  }
  async function importFolder(selected: boolean) {
    if (!available) return;
    setPicking(true);
    setFolder(false);
    setError("");
    setStatus("");
    try {
      const path = await open({ directory: true, multiple: false });
      if (!path) return;
      const { length: count } = await pet.editLibrary({ type: "folder", path, selected: selected ? [...curated] : null });
      setStatus(count ? `已导入 ${count} 个新动作` : "所选动作已在素材库中");
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setPicking(false); }
  }
  const add = <div className="pet-options">
    <button disabled={!available || picking} aria-expanded={folder} onClick={()=>setFolder(!folder)}><FolderOpen />导入文件夹</button>
    <button className="pet-import" disabled={!available || picking} onClick={choose}><Import />导入 GIF</button>
  </div>;
  const folderActions = folder && <div className="pet-row">
    <p>精选按「角色 / 场景 / 文件名」匹配，重复内容跳过。</p>
    <div className="pet-options"><button onClick={()=>importFolder(false)}>全部 GIF</button>
      <button className="pet-apply" onClick={()=>importFolder(true)}>仅精选 · {curated.size}</button></div>
  </div>;
  return <>
  <section ref={page} className="workspace-page pet-page" aria-label="桌宠管理" hidden={!!workshop}>
    <div className="workspace-page-content" style={{ minHeight: `calc(100% + ${offset}px)` }}>
      <header>
        <button className="pet-back" onClick={onClose}><ArrowLeft />返回会话</button>
        {pet?.rules && <button className="pet-workshop" onClick={() => enterWorkshop()}><Workflow aria-hidden="true" />桌宠工坊</button>}
      </header>
      {pet && (pet.clips.length > 0 || pet.mode !== "off") && <div className="pet-setting">
        <h2>显示方式</h2>
        <div className="pet-views" role="group" aria-label="桌宠位置">
          {petModes.map(({ value, label }) => <button key={value} aria-pressed={pet.mode === value}
            disabled={pet.busy || (value !== "off" && !pet.clips.length)} onClick={() => pet.selectMode(value)}>{label}</button>)}
        </div>
      </div>}
      {!editingSprite && status && <p role="status">{status}</p>}
      {picking && pet?.busy && <p role="status">正在校验并导入素材…</p>}
      {pet?.error && <p role="alert">{pet.error}</p>}
      {error && <p role="alert">{error}</p>}
      {!pet?.clips.length && <div className="pet-empty">
        {!pet || pet.busy || (pet.count !== 0 && !pet.error) ? <h2>正在读取桌宠素材</h2> : <>
          <h2>{pet.error ? "无法读取桌宠素材" : "未找到桌宠素材"}</h2>
          {available && <><p>将 GIF 拖到这里，或从电脑选择。单个不超过 2 MiB。</p>{add}{folderActions}</>}
          <button onClick={pet.inspectPack}>重新读取</button>
        </>}
      </div>}
      {pet?.rules && <>
        <section className="pet-appearance" aria-label="桌宠形象">
          <div className="pet-setting"><h2>桌宠形象</h2>
            <div className="pet-views" role="group" aria-label="形象设置">
              <button aria-pressed={!editingSprite} onClick={() => switchView(false)}>GIF 表情</button>
              <button aria-pressed={editingSprite} onClick={() => switchView(true)}>精灵图</button>
            </div>
          </div>
          {!!pet.clips.length && !editingSprite && add}
          <SpriteStudio clips={pet.clips} store={sprites} off={pet.mode === "off"} visible={editingSprite}
            suspended={!!workshop || !active} onArrange={enterWorkshop} />
        </section>
        {!!pet.clips.length && !editingSprite && folderActions}
        {!editingSprite && sprites.active && <div className="pet-row">
          <p>正在使用精灵图，GIF 规则已保留。</p>
          <button className="pet-import" disabled={sprites.busy} onClick={() => sprites.save(sprites.saved, false).catch(reason => setError(errorMessage(reason)))}>切回 GIF</button>
        </div>}
        {!editingSprite && sprites.error && <p role="alert">{sprites.error}</p>}
      </>}
      {pet?.rules && <div hidden={editingSprite}><RuleEditor pet={pet} rules={pet.rules} /></div>}
    </div>
  </section>
  {pet?.rules && workshop && <div className="workspace-page pet-page pet-workshop-page">
    <Suspense fallback={<p role="status">正在打开工坊…</p>}>
      <Workshop visible={active} pet={pet} askAgent={askAgent} renderModelPicker={renderModelPicker} sprite={sprites.active} template={workshop.template} close={() => setWorkshop(undefined)} />
    </Suspense>
  </div>}
  </>;
}

function CustomClip({ clip, pet, onDeleted }: { clip: Clip; pet: PetState; onDeleted: () => void }) {
  const [mode, setMode] = useState<"rename" | "delete" | null>(null);
  const [label, setLabel] = useState(clipLabel(clip));
  const [error, setError] = useState("");
  function cancel() { setMode(null); setError(""); setLabel(clipLabel(clip)); }
  async function confirm() {
    try {
      const id = clip.name;
      if (mode === "delete") {
        await pet.editLibrary({ type: "delete", id });
        onDeleted();
      } else {
        await pet.editLibrary({ type: "rename", id, label: label.trim() });
        setLabel(label.trim());
      }
      setError("");
      setMode(null);
    } catch (reason) { setError(errorMessage(reason)); }
  }
  if (!mode) return <div className="pet-tools">
    <button title="重命名" aria-label="重命名" disabled={pet.busy} onClick={() => setMode("rename")}><Pencil /></button>
    <button title="删除表情" aria-label="删除表情" disabled={pet.busy} onClick={() => setMode("delete")}><Trash2 /></button>
  </div>;
  return <form className="pet-edit" onSubmit={e => { e.preventDefault(); void confirm(); }} onKeyDown={e => {
    if (e.key === "Escape" && !pet.busy) { e.stopPropagation(); cancel(); }
  }}>
    {mode === "rename" ? <input autoFocus aria-label="表情名称" value={label} onChange={e => setLabel(e.target.value)} />
      : <p>删除副本和关联规则？原文件保留。</p>}
    {error && <p role="alert">{error}</p>}
    <div className="pet-tools"><button type="button" disabled={pet.busy} onClick={cancel}>取消</button>
      <button className={mode === "delete" ? "pet-delete" : ""} disabled={pet.busy || (mode === "rename" && !label.trim())}>{mode === "delete" ? "确认删除" : "保存"}</button></div>
  </form>;
}

function RuleEditor({ pet, rules }: { pet: PetState; rules: PetRules }) {
  const { clips, applyRules: save, busy: disabled } = pet;
  const galleryId = useId();
  const [expanded, setExpanded] = useState(true);
  const [draft, setDraft] = useState(rules);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState<Action | number | null>(null);
  const { initial: selected, pools, byName } = poolsFor(clips,draft);
  const otherRoles = typeof picker === "string" ? draft.bindings[picker]?.filter(id => !byName.has(id)) ?? [] : [];
  const custom = clips.filter(c => c.label).reverse();
  const roles = [...new Set(clips.map(c => groupOf(c)[0]))];
  const gallery = [...custom, ...clips.filter(c => !c.label)].filter(c => !draft.role || groupOf(c)[0] === draft.role);
  function change(patch: Partial<PetRules>) {
    setDraft(previous => ({ ...previous, ...patch }));
    setError("");
  }
  function apply() {
    try { setDraft(save(draft)); setError(""); } catch (reason) { setError(errorMessage(reason)); }
  }
  return <>
    <div className="pet-row"><h2 className="pet-default-heading">
      <button aria-controls={galleryId} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        默认表情<ChevronRight aria-hidden="true" />
      </button>
      {!expanded && <span title={clipLabel(selected)}>{clipLabel(selected)}</span>}
    </h2><div className="pet-options">
      <span>{clips.length} 个动作{custom.length > 0 && ` · 自定义 ${custom.length}/1024`}</span>
      {roles.length > 1 && <select aria-label="播放角色" value={draft.role} onChange={e=>{
        const role=e.target.value;
        change({ role, initial: poolsFor(clips,{ ...draft, role }).initial.name });
      }}><option value="">全部角色</option>{roles.map(role=><option key={role}>{role}</option>)}</select>}
    </div></div>
    <div className="pet-collection" id={galleryId} hidden={!expanded}>
      {selected && <figure className="pet-preview">
        <PetImage clip={selected} alt="默认表情预览" />
        <figcaption title={clipLabel(selected)}>{clipLabel(selected)}</figcaption>
        {selected.label && <CustomClip key={selected.name} pet={pet} clip={selected} onDeleted={() => {
          const remaining = clips.filter(c => c.name !== selected.name);
          if (remaining.length) setDraft(previous => withoutClip(previous, selected.name, remaining));
        }} />}
      </figure>}
      <PetGallery key={draft.role} clips={gallery} selected={[selected.name]} choose={initial => change({initial})} disabled={disabled} label="选择默认表情" />
    </div>
    <div className="pet-row"><h2>自动切换</h2><input type="checkbox" role="switch" aria-label="自动切换" checked={draft.automatic} onChange={e=>change({ automatic:e.target.checked })} /></div>
    {draft.automatic && <>
      <label className="pet-row">时段外随机轮播<span><input aria-label="轮播间隔（秒）" type="number" min={5} max={3600} value={draft.intervalSeconds || ""} onChange={e=>change({ intervalSeconds:Number(e.target.value) })} /> 秒</span></label>
      <details className="pet-bindings">
        <summary><ChevronRight />动作关联</summary>
        <div>{actionKeys.map(key => <div className="pet-binding" key={key}>{actions[key][0]}
          <button disabled={disabled} aria-label={actions[key][0]} onClick={()=>setPicker(key)}><span>
            {pools[key].length > 1 ? `${pools[key].length} 个随机动作` : pools[key].length ? clipLabel(pools[key][0]) : "不触发"}
          </span><ChevronRight /></button>
        </div>)}</div>
      </details>
      <div className="pet-row"><h2>每日时段</h2><button disabled={draft.windows.length>=24} onClick={()=>change({ windows:[...draft.windows,{from:"08:00",to:"09:00",clip:selected.name}] })}><Plus />添加时段</button></div>
      <p>按本地时间播放，可跨午夜。重叠时优先使用靠前的规则。</p>
      {draft.windows.map((slot,i) => {
        const clip = clips.find(c=>c.name===slot.clip)!;
        function edit(field: keyof typeof slot, value: string) {
          change({ windows:draft.windows.map((s,j)=>i===j ? {...s,[field]:value} : s) });
        }
        return <div className="pet-slot" key={i}>
          <input type="time" aria-label={`时段 ${i+1} 开始`} value={slot.from} onChange={e=>edit("from",e.target.value)} />
          <span>至</span><input type="time" aria-label={`时段 ${i+1} 结束`} value={slot.to} onChange={e=>edit("to",e.target.value)} />
          <button className="pet-slot-choice" aria-label={`时段 ${i+1} 表情`} onClick={()=>setPicker(i)}><span>{clipLabel(clip)}{!byName.has(slot.clip) ? " · 已跳过" : isMealPreset(slot,clip) ? " · 短播" : ""}</span><ChevronRight /></button>
          <button title="删除时段" aria-label={`删除时段 ${i+1}`} onClick={()=>change({windows:draft.windows.filter((_,j)=>j!==i)})}><Trash2 /></button>
        </div>;
      })}
    </>}
    {picker !== null && <PetPicker action={typeof picker === "string" ? picker : undefined}
      clips={gallery} role={draft.role} reserved={otherRoles.length} value={typeof picker === "number" ? [draft.windows[picker].clip] : pools[picker].map(c=>c.name)}
      onCancel={()=>setPicker(null)} onSave={names=>{
        if (typeof picker === "number") {
          if (names?.length) change({windows:draft.windows.map((slot,i)=>i===picker ? {...slot,clip:names[0]} : slot)});
        } else {
          change(editBinding(draft, picker, names, otherRoles));
        }
        setPicker(null);
      }} />}
    <footer>
      {pet.recovery && <p role="alert">{pet.recovery}</p>}
      {error && <p role="alert">{error}</p>}
      <button onClick={()=>change(defaultRules(clips))}>恢复默认</button>
      <button className="pet-apply" disabled={disabled || (!pet.recovery && JSON.stringify(draft)===JSON.stringify(rules))} onClick={apply}>应用规则</button>
    </footer>
  </>;
}
