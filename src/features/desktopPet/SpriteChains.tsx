import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Copy, ListVideo, Pencil, Play, Plus, Trash2, Workflow, X } from "lucide-react";
import { actorOf } from "./dogAtlas";
import { loadChains, maxChains, maxName, maxSteps, saveChains, type Chain, type ChainClip } from "./previewChains";

export type ChainDraft = Chain & { original?: Chain; deleting?: boolean };

type Props = {
  storageKey: string; clips: ChainClip[]; friends: boolean; presets: Chain[]; all: number[][];
  row: number; step?: number[]; playing?: number[][]; play: (steps: number[][]) => void;
  select: (row?: number, step?: number[]) => void;
  draft?: ChainDraft; setDraft: (draft?: ChainDraft) => void; disabled: boolean;
};

export function SpriteChains({ storageKey, clips, friends, presets, all, row, step, playing, play, select, draft, setDraft, disabled }: Props) {
  const [{ chains, warning }, setSaved] = useState(() => loadChains(storageKey, clips));
  const [error, setError] = useState("");
  const deleting = draft?.deleting;
  const toolbar = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<number | null>(null);
  const options = [...presets, ...chains];
  const scene = options.find(c => step && c.steps.includes(step)) ?? presets.find(c => c.steps.some(([r]) => r === row)) ?? presets[0];
  const steps = draft?.steps ?? scene?.steps ?? all;
  const index = step ? steps.indexOf(step) : steps.findIndex(([r]) => r === row);
  const custom = chains.includes(scene);
  const full = chains.length >= maxChains;

  useLayoutEffect(() => {
    if (draft || focusAfter.current === null) return;
    toolbar.current?.querySelector<HTMLButtonElement>(`[data-chain="${focusAfter.current}"]`)?.focus();
    focusAfter.current = null;
  }, [draft]);

  function edit(source?: Chain) {
    const original = source && chains.includes(source) ? source : undefined;
    const copy = source?.steps.map(s => [...s]) ?? [];
    const selected = copy[Math.max(index, 0)];
    focusAfter.current = source ? options.indexOf(source) : -1;
    setDraft({ original, name: original?.name ?? (source ? `${source.name}副本` : ""), steps: copy });
    select(selected?.[0], selected);
  }

  function close(next?: Chain) {
    if (next && !draft?.original) focusAfter.current = options.length;
    else if (deleting) focusAfter.current = -1;
    const selected = next?.steps[0] ?? options[focusAfter.current ?? -1]?.steps[0];
    setError(""); setDraft(undefined);
    select(deleting ? 0 : selected?.[0], deleting ? undefined : selected);
  }

  function save() {
    if (!draft) return;
    const name = draft.name.trim();
    if (!deleting && (name === "动作连播" || options.some(c => c !== draft.original && c.name === name))) {
      setError("名称已使用，请换一个名称。"); return;
    }
    const next = { name, steps };
    const updated = deleting ? chains.filter(c => c !== draft.original) : draft.original ?
      chains.map(c => c === draft.original ? next : c) : [...chains, next];
    try { saveChains(storageKey, updated, clips); }
    catch { setError("未能保存到本机，请重试。"); return; }
    setSaved({ chains: updated });
    close(deleting ? undefined : next);
  }

  function changeStep(offset: number) {
    if (!draft || index < 0) return;
    const next = steps.slice();
    const [current] = next.splice(index, 1);
    if (offset) next.splice(index + offset, 0, current);
    const selected = next[Math.min(index + offset, next.length - 1)];
    setDraft({ ...draft, steps: next });
    select(selected?.[0], selected);
  }

  return <div className="pet-chains" ref={toolbar}>
    <div className="pet-action-heading">
      <h3><Workflow aria-hidden="true" />{draft ? "编辑动作链" : "动作链"}</h3>
      {!draft && <div className="pet-chain-tools">
        <button onClick={() => play(all)} aria-pressed={playing === all}><ListVideo />动作连播</button>
        {scene && <button disabled={disabled || (!custom && full)} onClick={() => edit(scene)}>
          {custom ? <><Pencil />编辑</> : <><Copy />复制</>}
        </button>}
        <button data-chain="-1" disabled={disabled || full} onClick={() => edit()}><Plus />新建</button>
      </div>}
    </div>
    {!draft ? <div className="pet-sequences" role="group" aria-label="试播动作链">
      {options.map(({ name, steps: list }, i) => <button key={i} data-chain={i} aria-pressed={playing === list}
        data-scene={steps === list} onClick={() => play(list)}><Play aria-hidden="true" />{name}</button>)}
      {full && <p>已保存 {maxChains} 条，编辑已有动作链可删除。</p>}
    </div> : deleting ? <div key="delete" className="pet-chain-editor">
      <p>删除「{draft.original?.name}」？</p>
      <button data-cancel-chain autoFocus onClick={() => { setError(""); setDraft({ ...draft, deleting: false }); }}>取消删除</button>
      <button disabled={disabled} className="pet-delete" onClick={save}>确认删除</button>
    </div> : <div key="edit" className="pet-chain-editor">
      <input aria-label="动作链名称" placeholder="动作链名称" autoFocus maxLength={maxName} value={draft.name}
        onChange={e => { setError(""); setDraft({ ...draft, name: e.target.value }); }} />
      <button disabled={!steps.length} onClick={() => play(steps)}><Play />试播</button>
      <button data-cancel-chain onClick={() => close()}>取消</button>
      <button className="pet-apply" disabled={disabled || !steps.length || !draft.name.trim()} onClick={save}>保存</button>
    </div>}
    {warning && <p role="status">{warning}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="pet-chain" role="group" aria-label="试播顺序">
      {steps.map(([r], i) => <div key={i}>
        {i > 0 && <ChevronRight aria-hidden="true" />}
        <button aria-label={`查看第 ${i + 1} 步：${clips[r].label}`} aria-current={index === i ? "step" : undefined}
          onClick={() => select(r, steps[i])}>{friends && <small>{actorOf(r)}</small>}{clips[r].label}</button>
      </div>)}
    </div>
    {draft && !deleting && <div className="pet-chain-tools">
      <p>{steps.length === maxSteps ? `最多 ${maxSteps} 步` : "点击下方动作添加"}</p>
      {!!steps.length && <>
        <button aria-label="前移一步" title="前移一步" disabled={index <= 0} onClick={() => changeStep(-1)}><ArrowLeft /></button>
        <button aria-label="后移一步" title="后移一步" disabled={index < 0 || index >= steps.length-1} onClick={() => changeStep(1)}><ArrowRight /></button>
        <button aria-label="移除这一步" title="移除这一步" disabled={index < 0} onClick={() => changeStep(0)}><X /></button>
      </>}
      {draft.original && <button className="pet-delete" onClick={() => { setError(""); setDraft({ ...draft, deleting: true }); }}><Trash2 />删除动作链</button>}
    </div>}
  </div>;
}
