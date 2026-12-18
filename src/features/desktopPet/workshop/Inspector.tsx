import { useState, type ReactNode } from "react";
import { NodeToolbar, Position, useInternalNode, useStore, useViewport } from "@xyflow/react";
import { Copy, Play, SlidersHorizontal, Square, Trash2, X } from "lucide-react";
import { CompactIconButton } from "../../../shared/CompactIconButton";
import { phases } from "../petRules";
import { ports, title, typeNames, type Link } from "./edit";
import { fork, triggers, type Flow, type Step, type Trigger } from "./graph";
import type { Motion } from "./library";

type Props = { flow: Flow; step: Step; items: Map<string, Motion>; preview: () => void; children: ReactNode; close: () => void; nameRef: React.Ref<HTMLInputElement>; rename: (name: string) => void;
  connect: (link: Link, target?: string) => void; change: (s: Step) => void; copy: () => void; remove: () => void };

// React Flow anchors the tools without scaling them. Keep the panel on the
// roomier side of the node and the playing pet clear of both connection ports.
function Anchor({ id, children, player }: { id: string; children: ReactNode; player: ReactNode }) {
  const node = useInternalNode(id);
  const { x, y, zoom } = useViewport();
  const width = useStore(state => state.width);
  const height = useStore(state => state.height);
  const connecting = useStore(state => state.connection.inProgress);
  const nodes = useStore(state => state.nodes);
  if (!node || !width || !height) return null;
  const pos = node.internals.positionAbsolute;
  const w = (node.measured.width ?? 0) * zoom, h = (node.measured.height ?? 0) * zoom;
  const center = x + pos.x * zoom + w / 2;
  const above = y + pos.y * zoom, below = height - above - h;
  const panelWidth = Math.min(width - 24, 248);
  const left = Math.min(width - 12 - panelWidth / 2, Math.max(12 + panelWidth / 2, center)) - center;
  let up = above, down = below;
  for (const other of nodes) {
    if (other.id === id || Math.abs((other.position.x - pos.x) * zoom - left) >= (panelWidth + w) / 2) continue;
    const dy = (other.position.y - pos.y) * zoom;
    if (dy < 0) up = Math.min(up, -dy - h);
    if (dy > 0) down = Math.min(down, dy - h);
  }
  // Reserve enough viewport space to expand the fields without flipping the bar.
  const panelHeight = 250, toolbarHeight = 56, minPreview = 88;
  const fitsToolsOnly = up >= toolbarHeight && up < minPreview + 16 && down >= minPreview + 16;
  const top = below < panelHeight ? above > below : above >= panelHeight &&
    (fitsToolsOnly || (down < toolbarHeight && up > down) || (down < panelHeight && up >= panelHeight));
  const room = (top ? above : below) - 24;
  const offscreen = center + w / 2 < 0 || center - w / 2 > width || above + h < 0 || below + h < 0;
  const clear = (top ? down : up) - 16;
  const opposite = clear >= minPreview;
  const size = Math.min(144, opposite ? clear : room - toolbarHeight);
  const side = top === opposite ? "top" : "bottom";
  return <NodeToolbar nodeId={id} isVisible offset={12} position={top ? Position.Top : Position.Bottom}
    className="pw-inspector nodrag nopan nowheel" role="group" aria-label="节点属性" data-top={top}
    style={{ left, width: panelWidth, visibility: connecting || offscreen ? "hidden" : "visible" }}>
    <div className="pw-tools" style={{ maxHeight: room - (player && !opposite ? size + 4 : 0) }}>{children}</div>
    {player && <div className="pw-solo" style={{ width: size, [side]: `calc(100% + ${opposite ? h + 16 : 4}px)` }}>{player}</div>}
  </NodeToolbar>;
}

export function Inspector({ step: s, flow, items, change, connect, close, copy, remove, rename, nameRef, children, preview }: Props) {
  const [expanded, expand] = useState(s.kind !== "play");
  return <Anchor id={s.id} player={children}>
    <div className="pw-actions">
      {s.kind === "play" ? <button className="pw-try" disabled={!items.has(s.action)} onClick={preview}
        aria-label={children ? "停止动作" : "试播动作"}>{children ? <><Square />停止</> : <><Play />试播</>}</button> : <strong>{typeNames[s.kind]}</strong>}
      {s.kind !== "start" && <>
        <button aria-label="节点参数" aria-expanded={expanded} onClick={() => expand(!expanded)}><SlidersHorizontal />参数</button>
        <CompactIconButton label="复制" icon={<Copy />} onClick={copy} />
        <CompactIconButton label="移除" title="移除 (Del)" icon={<Trash2 />} onClick={remove} />
      </>}
      <CompactIconButton label="关闭属性" icon={<X />} onClick={close} />
    </div>
    {expanded && <div className="pw-fields">
      {s.kind === "start" && <>
        <label>工作流名称<input ref={nameRef} maxLength={32} value={flow.name} onChange={e => rename(e.target.value)} /></label>
        <label>触发方式<select value={s.event} onChange={e => change({ ...s, event: e.target.value as Trigger })}>
          {Object.entries(triggers).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {s.event === "clock" && <label>本地时间<input type="time" value={s.time} onChange={e => change({ ...s, time: e.target.value })} /></label>}
      </>}
      {s.kind === "play" && <>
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
    </div>}
  </Anchor>;
}
