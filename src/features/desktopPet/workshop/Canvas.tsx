import { createContext, useContext, useEffect, useState } from "react";
import { Background, Handle, Position, ReactFlow, useReactFlow, useStore, type Node, type NodeProps } from "@xyflow/react";
import { Maximize, Minus, Plus, Workflow } from "lucide-react";
import { ports, title, typeNames, type Link } from "./edit";
import { fork, type Flow, type Step } from "./graph";
import type { Motion } from "./library";
import { PetImage } from "../PetImage";
import { SpriteFrame } from "../SpriteFrame";
import "@xyflow/react/dist/base.css";

export const Stage = createContext<React.ComponentProps<typeof SpriteFrame>["sprite"] | undefined>(undefined);
export function Poster({ item }: { item: Motion }) {
  const stage = useContext(Stage);
  const base = item.local ?? stage;
  if (item.gif) return <img src={`data:image/gif;base64,${item.gif}`} alt="" draggable={false} />;
  if (item.clip) return <PetImage clip={item.clip} poster />;
  if (base && item.row !== undefined) return <SpriteFrame sprite={base} row={item.row} thumbnail start={base.tracks[item.row].enter} />;
  return <Workflow />;
}

type Block = Node<{ step: Step; items: Map<string, Motion>; active: boolean }, Step["kind"]>;
function Card({ data: { step, items, active } }: NodeProps<Block>) {
  const item = step.kind === "play" && items.get(step.action);
  return <div className="pw-card" data-active={active}>
    {step.kind !== "start" && <Handle type="target" position={Position.Left} />}
    {item && <Poster item={item} />}
    <div><small>{item ? item.actor : typeNames[step.kind]}</small><strong>{title(step, items)}</strong></div>
    {ports(step).map(([port, label]) => <Handle key={port} id={port} type="source" position={Position.Right}
      style={{top: fork(step) ? port === "next" ? "28%" : "72%" : "50%"}}>
      {fork(step) && <span>{label}</span>}
    </Handle>)}
  </div>;
}
const nodeTypes = { start: Card, play: Card, wait: Card, condition: Card, loop: Card, random: Card };
// Fixed-size controlled nodes must retain their measurements on every edit;
// otherwise React Flow discards the port bounds until the next resize.
const cardSize = { width: 160, height: 76 };
type Props = { children: React.ReactNode; flow: Flow; items: Map<string, Motion>; selected?: string; active?: string; drop?: string; preview: (step: Step) => void;
  select: (id?: string) => void; connect: (edge: Link, target?: string) => void; change: (step: Step) => void };

export function Canvas({ children, flow, items, selected, active, drop, select, connect, change, preview }: Props) {
  const graph = useReactFlow();
  const width = useStore(state => state.width);
  const height = useStore(state => state.height);
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      const n = graph.getNode(selected);
      if (!n) return;
      const viewport = graph.getViewport();
      const x = viewport.x + n.position.x * viewport.zoom, y = viewport.y + n.position.y * viewport.zoom;
      if (x < 12 || x + cardSize.width * viewport.zoom > width - 12 || y < 12 || y + cardSize.height * viewport.zoom > height - 12)
        void graph.setCenter(n.position.x + cardSize.width / 2, n.position.y + cardSize.height / 2, { zoom: Math.max(.85, viewport.zoom) });
    });
    return () => cancelAnimationFrame(frame);
  }, [graph, selected, width, height]);
  const [drag, move] = useState<{id: string; position: { x: number; y: number }}>();
  const nodes: Block[] = flow.steps.map(step => ({ id: step.id, type: step.kind, selected: step.id === selected,
    position: drag?.id === step.id ? drag.position : { x: step.x, y: step.y }, ...cardSize, measured: cardSize,
    className: drop === step.id ? "pw-target" : undefined,
    ariaLabel: title(step, items), data: { step, items, active: active === step.id } }));
  const edges = flow.steps.flatMap(s => ports(s).flatMap(([port]) => {
    const target = port === "next" ? s.next : fork(s) ? s.alt : undefined;
    const id = `${s.id}:${port}`;
    return target ? [{ source: s.id, target, sourceHandle: port, id, interactionWidth: 28, className: drop === id ? "pw-target" : undefined }] : [];
  }));
  return <div className="pw-canvas" onKeyDown={e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const id = (e.target as HTMLElement).closest<HTMLElement>(".react-flow__node")?.dataset.id;
    const step = flow.steps.find(s => s.id === id);
    if (!step) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === " " && step.kind === "play") preview(step);
    else select(step.id);
  }}>
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{maxZoom: 1, padding: .23}}
      minZoom={.2} maxZoom={2} deleteKeyCode={null} disableKeyboardA11y nodesFocusable edgesFocusable={false}
      onNodeClick={(event, n) => {
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true });
        select(n.id);
      }}
      onNodeDoubleClick={(_, n) => preview(n.data.step)} onPaneClick={() => select()}
      onNodeDrag={(_, n) => move(n)} onNodeDragStop={(_, n) => {
        move(undefined);
        select(n.id);
        change({ ...n.data.step, x: Math.round(n.position.x), y: Math.round(n.position.y) });
      }}
      onConnect={({source, sourceHandle, target}) => connect({ id: source, port: sourceHandle === "alt" ? "alt" : "next" }, target)}>
      <Background gap={22} size={1} color="var(--border-default)" />
    </ReactFlow>
    {children}
    <div className="pw-zoom">
      <button aria-label="缩小" onClick={() => graph.zoomOut()}><Minus /></button>
      <button aria-label="适应画布" onClick={() => graph.fitView({ maxZoom: 1 })}><Maximize /></button>
      <button aria-label="放大" onClick={() => graph.zoomIn()}><Plus /></button>
    </div>
  </div>;
}
