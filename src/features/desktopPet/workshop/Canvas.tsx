import { createContext, useContext, useEffect, useState } from "react";
import { Background, Handle, Position, ReactFlow, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { Maximize, Minus, Plus, Workflow } from "lucide-react";
import { ports, title, typeNames, type Link } from "./edit";
import { fork, type Flow, type Step } from "./graph";
import type { Motion } from "./library";
import { PetImage } from "../PetImage";
import { SpriteFrame } from "../SpriteFrame";
import "@xyflow/react/dist/base.css";

export const Stage = createContext<React.ComponentProps<typeof SpriteFrame>["sprite"] | undefined>(undefined);
export function Poster({ item }: { item: Motion }) {
  const base = useContext(Stage);
  if (item.gif) return <img src={`data:image/gif;base64,${item.gif}`} alt="" draggable={false} />;
  if (item.clip) return <PetImage clip={item.clip} poster />;
  if (base && item.row !== undefined) return <SpriteFrame sprite={base} row={item.row} thumbnail start={base.tracks[item.row].enter} />;
  return <Workflow />;
}

type Block = Node<{ step: Step; items: Map<string, Motion>; active: boolean }, "motion">;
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
const nodeTypes = { motion: Card };
type Props = { flow: Flow; items: Map<string, Motion>; selected?: string; active?: string;
  select: (id?: string) => void; connect: (edge: Link, target?: string) => void; change: (step: Step) => void };

export function Canvas({ flow, items, selected, active, select, connect, change }: Props) {
  const graph = useReactFlow();
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      const n = graph.getNode(selected);
      if (!n) return;
      const {x, y} = graph.flowToScreenPosition(n.position);
      const canvas = document.querySelector(".pw-canvas")?.getBoundingClientRect();
      if (canvas && (x < canvas.left || x + 160 * graph.getZoom() > canvas.right || y < canvas.top || y + 76 * graph.getZoom() > canvas.bottom))
        void graph.setCenter(n.position.x + 80, n.position.y + 38, { zoom: Math.max(.85, graph.getZoom()) });
    });
    return () => cancelAnimationFrame(frame);
  }, [graph, selected]);
  const [drag, move] = useState<{id: string; position: { x: number; y: number }}>();
  const nodes: Block[] = flow.steps.map(step => ({ id: step.id, type: "motion", selected: step.id === selected,
    position: drag?.id === step.id ? drag.position : { x: step.x, y: step.y }, width: 160, height: 76,
    ariaLabel: title(step, items), data: { step, items, active: active === step.id } }));
  const edges = flow.steps.flatMap(s => ports(s).flatMap(([port]) => {
    const target = port === "next" ? s.next : fork(s) ? s.alt : undefined;
    return target ? [{ source: s.id, target, sourceHandle: port, id: `${s.id}:${port}`, interactionWidth: 28 }] : [];
  }));
  return <div className="pw-canvas">
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{maxZoom: 1, padding: .23}}
      minZoom={.2} maxZoom={2} deleteKeyCode={null} disableKeyboardA11y nodesFocusable edgesFocusable={false}
      onNodeClick={(_, n) => select(n.id)} onPaneClick={() => select()}
      onNodeDrag={(_, n) => move(n)} onNodeDragStop={(_, n) => {
        move(undefined);
        change({ ...n.data.step, x: Math.round(n.position.x), y: Math.round(n.position.y) });
      }}
      onConnect={({source, sourceHandle, target}) => connect({ id: source, port: sourceHandle === "alt" ? "alt" : "next" }, target)}>
      <Background gap={22} size={1} color="var(--border-default)" />
    </ReactFlow>
    <div className="pw-zoom">
      <button aria-label="缩小" onClick={() => graph.zoomOut()}><Minus /></button>
      <button aria-label="适应画布" onClick={() => graph.fitView({ maxZoom: 1 })}><Maximize /></button>
      <button aria-label="放大" onClick={() => graph.zoomIn()}><Plus /></button>
    </div>
  </div>;
}
