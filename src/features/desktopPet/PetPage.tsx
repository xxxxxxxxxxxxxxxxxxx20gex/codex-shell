import { useRef, useState } from "react";
import { ArrowLeft, FileUp, Plus, Sparkles, Trash2 } from "lucide-react";
import type { PluginPageProps } from "../../plugins/registry";
import { errorMessage } from "../../shared/errors";
import { petModes, type PetState } from "./petController";
import { clipLabel, defaultRules, editPrompt, parseRules, type Clip, type PetRules } from "./petRules";
import "./PetPage.css";

async function readGif(file: File): Promise<Clip> {
  if (!/\.gif$/i.test(file.name) || file.size > 256 * 1024 || file.size < 14) throw new Error(`${file.name}：需要 256 KiB 以内的 GIF`);
  const header = new DataView(await file.slice(0, 10).arrayBuffer());
  if (!/^GIF8[79]a$/.test(await file.slice(0, 6).text()) || header.getUint16(6, true) > 1024 || header.getUint16(8, true) > 1024) {
    throw new Error(`${file.name}：格式无效或尺寸超过 1024 像素`);
  }
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file.slice(0, file.size, "image/gif"));
  });
  const image = new Image();
  image.src = src;
  try { await image.decode(); } catch { throw new Error(`${file.name}：无法解码`); }
  return { name: file.name.slice(0, -4), src };
}

export function PetPage({ pet, onClose, ...ai }: PluginPageProps & { pet: PetState | null }) {
  const picker = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const busy = !pet || pet.busy || importing;
  const importButton = <button className="pet-import" disabled={busy} onClick={() => picker.current?.click()}><FileUp />{importing ? "正在导入…" : "导入 GIF"}</button>;
  async function importPack(files: File[]) {
    if (!pet || busy || !files.length) return;
    setError("");
    if (files.length > 32) { setError("最多选择 32 个 GIF"); return; }
    if (!window.confirm(`导入 ${files.length} 个 GIF？将替换自定义表情包及其规则，不改动原文件。`)) return;
    setImporting(true);
    try {
      const clips: Clip[] = [];
      for (const file of files) {
        clips.push(await readGif(file));
        // The controller survives navigation; only the originating page may submit this pack.
        if (!picker.current) return;
      }
      await pet.switchPack(true, clips);
    } catch (reason) { if (picker.current) setError(errorMessage(reason)); }
    finally { if (picker.current) setImporting(false); }
  }
  return <section className="workspace-page pet-page" aria-label="桌宠管理">
    <div className="workspace-page-content">
    <header><button onClick={onClose}><ArrowLeft />返回会话</button>
      <input ref={picker} hidden type="file" multiple accept="image/gif,.gif" aria-label="选择表情文件" onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void importPack(files);
      }} />
      {pet?.clips.length ? importButton : null}
    </header>
    {pet && (pet.clips.length > 0 || pet.mode !== "off") && <div className="pet-row"><h2>显示方式</h2><div className="pet-options" role="group" aria-label="桌宠位置">
      {petModes.map(({ value, label }) => <button key={value} aria-pressed={pet?.mode === value}
        disabled={busy || (value !== "off" && !pet?.clips.length)} onClick={() => pet?.selectMode(value)}>{label}</button>)}
    </div></div>}
    <div className="pet-row"><h2>表情包</h2><div className="pet-options" role="group" aria-label="切换表情包">
      {[false,true].map(custom => <button key={String(custom)} disabled={busy} aria-pressed={pet?.custom === custom}
        onClick={() => { setError(""); void pet?.switchPack(custom); }}>{custom ? "自定义" : "原始"}</button>)}
    </div></div>
    {(error || pet?.error) && <p role="alert">{error || pet?.error}</p>}
    {!pet?.clips.length && <div className="pet-empty">
      <h2>{busy ? (importing ? "正在导入表情" : "正在读取表情包") : "还没有表情"}</h2>
      <p>一次最多 32 个 GIF，每个不超过 256 KiB，宽高不超过 1024 像素。</p>
      {importButton}
    </div>}
    {pet?.rules && <RuleEditor key={JSON.stringify([pet.custom,pet.clips.map(c=>c.name),pet.rules])}
      clips={pet.clips} custom={pet.custom} rules={pet.rules} save={pet.applyRules} disabled={busy} {...ai} />}
    </div>
  </section>;
}

type EditorProps = Omit<PluginPageProps, "onClose"> & {
  clips: Clip[]; custom: boolean; rules: PetRules; save: (rules: PetRules) => void; disabled: boolean;
};

function RuleEditor({ rules, clips, custom, save, disabled, prepareDraft, readLastReply }: EditorProps) {
  const [draft, setDraft] = useState(rules);
  const [request, setRequest] = useState("");
  const [json, setJson] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const selected = clips.find(clip => clip.name === draft.initial);
  const options = clips.map(c => <option key={c.name} value={c.name}>{custom ? c.name : clipLabel(c.name)}</option>);
  function change(patch: Partial<PetRules>) {
    setDraft(previous => ({ ...previous, ...patch }));
    setError(""); setStatus("");
  }
  function attempt(action: () => void) {
    setError(""); setStatus("");
    try { action(); } catch (reason) { setError(errorMessage(reason)); }
  }
  function preview(text: string) {
    attempt(() => {
      if (!text.trim()) throw new Error("没有可读取的规则，请粘贴 AI 返回的 JSON");
      change(parseRules(text, clips));
      setStatus("方案已载入下方，确认后应用");
    });
  }
  return <>
    <div className="pet-row"><h2>默认表情</h2><span>{clips.length} 个动作</span></div>
    <div className="pet-collection">
      {selected && <figure className="pet-preview">
        <img src={selected.src} alt="默认表情预览" />
        <figcaption title={selected.name}>{custom ? selected.name : clipLabel(selected.name)}</figcaption>
      </figure>}
      <div className="pet-gallery" role="group" aria-label="选择默认表情">
        {clips.map(({ name, src }) => <button key={name} title={name} aria-pressed={draft.initial === name}
          onClick={() => change({ initial: name })}><img loading="lazy" src={src} alt="" /><span>{custom ? name : clipLabel(name)}</span></button>)}
      </div>
    </div>
    <details className="pet-ai"><summary><Sparkles />AI 编辑规则</summary>
      <p>将需求、表情名称和规则填入当前对话草稿，不包含图片。手动发送后，回到这里读取回复。</p>
      <textarea aria-label="桌宠编辑需求" placeholder="例如：晚上十一点到早上七点睡觉，其余时间每两分钟换一次" value={request} maxLength={1000} onChange={e=>setRequest(e.target.value)} />
      <div className="pet-row"><button disabled={!request.trim() || !prepareDraft || disabled}
        onClick={() => attempt(() => prepareDraft?.(editPrompt(request.trim(), parseRules(JSON.stringify(draft), clips), clips, custom)))}>填入对话草稿</button>
        <button onClick={() => preview(readLastReply())}>读取最近回复</button></div>
      {!prepareDraft && <p>请先处理已有草稿或编辑内容，并使用普通对话模式。</p>}
      <details><summary>JSON 接口</summary>
        <textarea aria-label="规则 JSON" value={json} placeholder="粘贴完整规则 JSON" maxLength={16384} onChange={e=>setJson(e.target.value)} />
        <div className="pet-row"><button onClick={() => setJson(JSON.stringify(draft,null,2))}>显示当前规则</button><button onClick={() => preview(json)}>预览 JSON</button></div>
      </details>
    </details>
    {status && <p role="status">{status}</p>}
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
      <button className="pet-apply" disabled={disabled || JSON.stringify(draft)===JSON.stringify(rules)} onClick={()=>attempt(()=>save(draft))}>应用规则</button>
    </footer>
  </>;
}
