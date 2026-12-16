import { useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { ArrowLeft, ChevronRight, Import, Pencil, Plus, Trash2 } from "lucide-react";
import type { PluginPageProps } from "../../plugins/registry";
import { errorMessage } from "../../shared/errors";
import { useDropPaths } from "../../shared/useDropPaths";
import { petModes, type PetState } from "./petController";
import { actionKeys, actions, clipLabel, defaultRules, withoutClip, type Clip, type PetRules } from "./petRules";
import "./PetPage.css";

export function PetPage({ pet, onClose }: PluginPageProps & { pet: PetState | null }) {
  const page = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const available = pet && !pet.busy && (pet.count === 0 || pet.clips.length > 0);
  async function importGifs(paths: string[]) {
    if (!available || !paths.length) return;
    setError("");
    page.current?.scrollTo({ top: 0 });
    try {
      await pet.editLibrary({ type: "import", paths });
      page.current?.querySelector(".pet-gallery")?.scrollTo({ top: 0 });
    } catch (reason) { setError(errorMessage(reason)); }
  }
  useDropPaths(page, paths => void importGifs(paths), setError);
  async function choose() {
    setPicking(true);
    try {
      const paths = await open({ multiple: true, filters: [{ name: "GIF", extensions: ["gif"] }] });
      if (paths) await importGifs(paths);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setPicking(false); }
  }
  const add = <button className="pet-import" disabled={!available || picking} onClick={choose}><Import />导入 GIF</button>;
  return <section ref={page} className="workspace-page pet-page" aria-label="桌宠管理">
    <div className="workspace-page-content">
      <header><button onClick={onClose}><ArrowLeft />返回会话</button>
        {!!pet?.clips.length && <div className="pet-options"><span>支持拖入 · 单个 ≤ 2 MiB</span>{add}</div>}
      </header>
      {pet && (pet.clips.length > 0 || pet.mode !== "off") && <div className="pet-row">
        <h2>显示方式</h2>
        <div className="pet-options" role="group" aria-label="桌宠位置">
          {petModes.map(({ value, label }) => <button key={value} aria-pressed={pet.mode === value}
            disabled={pet.busy || (value !== "off" && !pet.clips.length)} onClick={() => pet.selectMode(value)}>{label}</button>)}
        </div>
      </div>}
      {pet?.error && <p role="alert">{pet.error}</p>}
      {error && <p role="alert">{error}</p>}
      {!pet?.clips.length && <div className="pet-empty">
        {!pet || pet.busy || (pet.count !== 0 && !pet.error) ? <h2>正在读取桌宠素材</h2> : <>
          <h2>{pet.error ? "无法读取桌宠素材" : "未找到桌宠素材"}</h2>
          {available && <><p>将 GIF 拖到这里，或从电脑选择。单个不超过 2 MiB。</p>{add}</>}
          <button onClick={pet.inspectPack}>重新读取</button>
        </>}
      </div>}
      {pet?.rules && <RuleEditor pet={pet} rules={pet.rules} />}
    </div>
  </section>;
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
  const [draft, setDraft] = useState(rules);
  const [error, setError] = useState("");
  const selected = clips.find(clip => clip.name === draft.initial);
  const custom = clips.filter(c => c.label).reverse();
  const gallery = [...custom, ...clips.filter(c => !c.label)];
  const options = gallery.map(c => <option key={c.name} value={c.name}>{clipLabel(c)}{c.label && " · 自定义"}</option>);
  function change(patch: Partial<PetRules>) {
    setDraft(previous => ({ ...previous, ...patch }));
    setError("");
  }
  function apply() {
    try { save(draft); } catch (reason) { setError(errorMessage(reason)); }
  }
  return <>
    <div className="pet-row"><h2>默认表情</h2><span>{clips.length} 个动作{custom.length > 0 && ` · 自定义 ${custom.length}/32`}</span></div>
    <div className="pet-collection">
      {selected && <figure className="pet-preview">
        <img src={selected.src} alt="默认表情预览" />
        <figcaption title={clipLabel(selected)}>{clipLabel(selected)}</figcaption>
        {selected.label && <CustomClip key={selected.name} pet={pet} clip={selected} onDeleted={() => {
          const remaining = clips.filter(c => c.name !== selected.name);
          if (remaining.length) setDraft(previous => withoutClip(previous, selected.name, remaining));
        }} />}
      </figure>}
      <div className="pet-gallery" role="group" aria-label="选择默认表情">
        {gallery.map(c => <button key={c.name} title={c.label ?? c.name} aria-pressed={draft.initial === c.name}
          data-custom={!!c.label} disabled={disabled} onClick={() => change({ initial: c.name })}>
          <img loading="lazy" src={c.src} alt="" /><span>{clipLabel(c)}</span></button>)}
      </div>
    </div>
    <div className="pet-row"><h2>自动切换</h2><input type="checkbox" role="switch" aria-label="自动切换" checked={draft.automatic} onChange={e=>change({ automatic:e.target.checked })} /></div>
    {draft.automatic && <>
      <label className="pet-row">时段外随机轮播<span><input aria-label="轮播间隔（秒）" type="number" min={5} max={3600} value={draft.intervalSeconds || ""} onChange={e=>change({ intervalSeconds:Number(e.target.value) })} /> 秒</span></label>
      <details className="pet-bindings">
        <summary><ChevronRight />动作关联</summary>
        <div>{actionKeys.map(key => <label key={key}>{actions[key][0]}
          <select aria-label={actions[key][0]} value={draft.bindings[key]} onChange={e => change({ bindings: { ...draft.bindings, [key]: e.target.value } })}>
            <option value="">不触发</option>{options}
          </select>
        </label>)}</div>
      </details>
      <div className="pet-row"><h2>每日时段</h2><button disabled={draft.windows.length>=24} onClick={()=>change({ windows:[...draft.windows,{from:"08:00",to:"09:00",clip:draft.initial}] })}><Plus />添加时段</button></div>
      <p>按本地时间播放，可跨午夜。重叠时优先使用靠前的规则。</p>
      {draft.windows.map((slot,i) => {
        function edit(field: keyof typeof slot, value: string) {
          change({ windows:draft.windows.map((s,j)=>i===j ? {...s,[field]:value} : s) });
        }
        return <div className="pet-slot" key={i}>
          <input type="time" aria-label={`时段 ${i+1} 开始`} value={slot.from} onChange={e=>edit("from",e.target.value)} />
          <span>至</span><input type="time" aria-label={`时段 ${i+1} 结束`} value={slot.to} onChange={e=>edit("to",e.target.value)} />
          <select aria-label={`时段 ${i+1} 表情`} value={slot.clip} onChange={e=>edit("clip",e.target.value)}>{options}</select>
          <button title="删除时段" aria-label={`删除时段 ${i+1}`} onClick={()=>change({windows:draft.windows.filter((_,j)=>j!==i)})}><Trash2 /></button>
        </div>;
      })}
    </>}
    <footer>
      {error && <p role="alert">{error}</p>}
      <button onClick={()=>change(defaultRules(clips))}>恢复默认</button>
      <button className="pet-apply" disabled={disabled || JSON.stringify(draft)===JSON.stringify(rules)} onClick={apply}>应用规则</button>
    </footer>
  </>;
}
