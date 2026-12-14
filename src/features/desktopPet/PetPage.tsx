import { useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import type { PluginPageProps } from "../../plugins/registry";
import { errorMessage } from "../../shared/errors";
import { petModes, type PetState } from "./petController";
import { clipLabel, defaultRules, type Clip, type PetRules } from "./petRules";
import "./PetPage.css";

export function PetPage({ pet, onClose }: PluginPageProps & { pet: PetState | null }) {
  return <section className="workspace-page pet-page" aria-label="桌宠管理">
    <div className="workspace-page-content">
      <header><button onClick={onClose}><ArrowLeft />返回会话</button></header>
      {pet && (pet.clips.length > 0 || pet.mode !== "off") && <div className="pet-row">
        <h2>显示方式</h2>
        <div className="pet-options" role="group" aria-label="桌宠位置">
          {petModes.map(({ value, label }) => <button key={value} aria-pressed={pet.mode === value}
            disabled={pet.busy || (value !== "off" && !pet.clips.length)} onClick={() => pet.selectMode(value)}>{label}</button>)}
        </div>
      </div>}
      {pet?.error && <p role="alert">{pet.error}</p>}
      {!pet?.clips.length && <div className="pet-empty">
        {!pet || pet.busy ? <h2>正在读取桌宠素材</h2> : <>
          <h2>{pet.error ? "无法读取桌宠素材" : "未找到桌宠素材"}</h2>
          <p>请按使用说明将原版 GIF 放入桌宠素材目录。</p>
          <button onClick={pet.inspectPack}>重新读取</button>
        </>}
      </div>}
      {pet?.rules && <RuleEditor key={JSON.stringify(pet.rules)}
        clips={pet.clips} rules={pet.rules} save={pet.applyRules} disabled={pet.busy} />}
    </div>
  </section>;
}

type EditorProps = { clips: Clip[]; rules: PetRules; save: (rules: PetRules) => void; disabled: boolean };

function RuleEditor({ rules, clips, save, disabled }: EditorProps) {
  const [draft, setDraft] = useState(rules);
  const [error, setError] = useState("");
  const selected = clips.find(clip => clip.name === draft.initial);
  const options = clips.map(c => <option key={c.name} value={c.name}>{clipLabel(c.name)}</option>);
  function change(patch: Partial<PetRules>) {
    setDraft(previous => ({ ...previous, ...patch }));
    setError("");
  }
  function apply() {
    try { save(draft); } catch (reason) { setError(errorMessage(reason)); }
  }
  return <>
    <div className="pet-row"><h2>默认表情</h2><span>{clips.length} 个动作</span></div>
    <div className="pet-collection">
      {selected && <figure className="pet-preview">
        <img src={selected.src} alt="默认表情预览" />
        <figcaption title={selected.name}>{clipLabel(selected.name)}</figcaption>
      </figure>}
      <div className="pet-gallery" role="group" aria-label="选择默认表情">
        {clips.map(({ name, src }) => <button key={name} title={name} aria-pressed={draft.initial === name}
          onClick={() => change({ initial: name })}><img loading="lazy" src={src} alt="" /><span>{clipLabel(name)}</span></button>)}
      </div>
    </div>
    <div className="pet-row"><h2>自动切换</h2><input type="checkbox" role="switch" aria-label="自动切换" checked={draft.automatic} onChange={e=>change({ automatic:e.target.checked })} /></div>
    {draft.automatic && <>
      <label className="pet-row">时段外随机轮播<span><input aria-label="轮播间隔（秒）" type="number" min={5} max={3600} value={draft.intervalSeconds || ""} onChange={e=>change({ intervalSeconds:Number(e.target.value) })} /> 秒</span></label>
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
