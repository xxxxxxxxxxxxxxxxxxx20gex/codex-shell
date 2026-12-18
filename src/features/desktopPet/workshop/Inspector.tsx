import { Copy, Trash2, X } from "lucide-react";
import { phases } from "../petRules";
import { ports, title, typeNames, type Link } from "./edit";
import { fork, triggers, type Flow, type Step, type Trigger } from "./graph";
import type { Motion } from "./library";

type Props = { flow: Flow; step: Step; items: Map<string, Motion>; children: React.ReactNode; close: () => void; nameRef: React.Ref<HTMLInputElement>; rename: (name: string) => void;
  connect: (link: Link, target?: string) => void; change: (s: Step) => void; copy: () => void; remove: () => void };

export function Inspector({ step: s, flow, items, change, connect, close, copy, remove, rename, nameRef, children }: Props) {
  return <aside className="pw-inspector" aria-label="节点属性">
    <div className="pw-row"><strong>{typeNames[s.kind]}</strong><button aria-label="关闭属性" onClick={close}><X /></button></div>
    {s.kind === "start" && <>
      <label>工作流名称<input ref={nameRef} maxLength={32} value={flow.name} onChange={e => rename(e.target.value)} /></label>
      <label>触发方式<select value={s.event} onChange={e => change({ ...s, event: e.target.value as Trigger })}>
        {Object.entries(triggers).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {s.event === "clock" && <label>本地时间<input type="time" value={s.time} onChange={e => change({ ...s, time: e.target.value })} /></label>}
    </>}
    {s.kind === "play" && <>
      {children}
      <label>播放动作<select value={s.action} onChange={e => change({ ...s, action: e.target.value, hold: undefined })}>
        {!items.has(s.action) && <option value={s.action}>动作已移除</option>}
        {[...items.values()].map(m => <option key={m.id} value={m.id}>{m.actor} · {m.label}</option>)}
      </select></label>
      <label>播放次数<input type="number" min={1} max={30} value={s.repeat} onChange={e => change({ ...s, repeat: Number(e.target.value), hold: undefined })} /></label>
      <label>速度 · {s.speed}%<input type="range" min={25} max={300} step={5} value={s.speed} onChange={e => change({ ...s, speed: Number(e.target.value) })} /></label>
      <label>衔接<select value={s.direct ? "cut" : "auto"} onChange={e => change({ ...s, direct: e.target.value === "cut" })}>
        <option value="auto">自然过渡</option><option value="cut">直接切换</option>
      </select></label>
    </>}
    {s.kind === "wait" && <>
      <label>等待秒数<input type="number" min={0.1} step={0.1} max={3600} value={s.ms / 1000} onChange={e => {
        const ms = Math.round(Number(e.target.value) * 1000);
        change({ ...s, ms, max: s.ms === s.max ? ms : Math.max(ms, s.max) });
      }} /></label>
      <label>随机上限（秒）<input type="number" min={s.ms / 1000} max={3600} step={0.1} value={s.max / 1000}
        onChange={e => change({ ...s, max: Math.round(Number(e.target.value) * 1000) })} /></label>
    </>}
    {s.kind === "condition" && <label>当前状态<select value={s.phase} onChange={e => change({ ...s, phase: e.target.value as typeof s.phase })}>
      {phases.map(k => <option key={k} value={k}>{triggers[k]}</option>)}
    </select></label>}
    {s.kind === "random" && <label>第一分支 · {s.chance}%<input type="range" value={s.chance} onChange={e => change({ ...s, chance: Number(e.target.value) })} /></label>}
    {s.kind === "loop" && <>
      <label>重复次数<input type="number" min={0} max={100} value={s.count} onChange={e => change({ ...s, count: Number(e.target.value) })} /></label>
      <small>0 表示持续到状态改变或被打断。</small>
    </>}
    {ports(s).map(([port, label]) => <label key={port}>{label}
      <select value={(port === "next" ? s.next : fork(s) && s.alt) || ""} onChange={e => connect({id:s.id, port}, e.target.value || undefined)}>
        <option value="">结束</option>
        {flow.steps.map((other, i) => other !== s && other.kind !== "start" && <option key={other.id} value={other.id}>{i} · {title(other, items)}</option>)}
      </select>
    </label>)}
    {s.kind !== "start" && <div className="pw-row"><button onClick={copy}><Copy />复制</button><button onClick={remove}><Trash2 />移除</button></div>}
  </aside>;
}
