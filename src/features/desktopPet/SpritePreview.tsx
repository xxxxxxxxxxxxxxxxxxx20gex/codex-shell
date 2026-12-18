import { memo, useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronRight, Import, LayoutGrid, Pause, Play, Square } from "lucide-react";
import { sleepRow, spriteLabels, type Sprite } from "./sprite";
import { SpriteFrame } from "./SpriteFrame";
import { switchPause, type ScheduleEnd } from "./spritePlayback";
import { rehearsals, role, roleCount } from "./companion";
import { actorOf, linkedPreview } from "./dogAtlas";
import { SpriteChains, type ChainDraft } from "./SpriteChains";
import { chainKey, maxSteps } from "./previewChains";
import { spriteGuide } from "./spriteGuide";
import { stories } from "./dogLife";
import { loopDelays, maxDuration, minimumDuration, originalDuration, setLoop, type Timing } from "./spriteTiming";

function Duration({ label, track, disabled, change }: {
  label: string; track: Timing; disabled: boolean; change: (duration: number) => void;
}) {
  const loop = loopDelays(track);
  const original = originalDuration(loop);
  const [seconds, setSeconds] = useState(String(track.duration / 1000));
  const duration = Math.round(Number(seconds) * 1000);
  const min = minimumDuration(loop);
  return <form className="pet-duration" onSubmit={e => { e.preventDefault(); change(duration); }}>
    <label>{label}时长<input type="number" min={min / 1000} max={maxDuration / 1000} step="0.001"
      required disabled={disabled} value={seconds} aria-label={`${label}时长（秒）`} onChange={e => setSeconds(e.target.value)} />秒</label>
    <button disabled={disabled || duration === track.duration}>应用</button>
    <button type="button" disabled={disabled || (track.duration === original && duration === original)}
      onClick={() => { setSeconds(String(original / 1000)); if (track.duration !== original) change(original); }}>恢复原速</button>
  </form>;
}

type Cursor = { row: number; start: number; paused: boolean };

// Only the lines containing the previous and current playback positions need refreshing.
const FrameLine = memo(function FrameLine({ sprite, variable, r, offset, current, cursor, select }: {
  sprite: Sprite; variable: boolean; r: number; offset: number; current: number; cursor: Cursor; select: (next: Cursor) => void;
}) {
  const count = sprite.tracks[r].delays.length;
  const width = sprite.columns;

  function move(event: KeyboardEvent<HTMLButtonElement>, r: number, c: number) {
    switch (event.key) {
      case "ArrowUp": if (variable) c -= width; else r--; break;
      case "ArrowDown": if (variable) c += width; else r++; break;
      case "ArrowLeft": c--; break;
      case "ArrowRight": c++; break;
      default: return;
    }
    event.preventDefault();
    if (c < 0 || c >= count || r < 0 || r >= sprite.tracks.length) return;
    event.currentTarget.closest("table")?.querySelector<HTMLButtonElement>(`[data-frame="${r}:${c}"]`)?.focus();
    select({ row: r, start: c, paused: true });
  }
  return <tr>
    <th scope="row">{variable ? `${offset+1}–${Math.min(offset+width,count)}` :
      <button aria-pressed={r === cursor.row} onClick={() => select({ row: r, start: 0, paused: false })}>{spriteLabels[r]}</button>}</th>
    {Array.from({ length: width }, (_, i) => {
      const c = offset + i;
      const selected = cursor.row === r && cursor.start === c;
      return <td key={c}>{c < count && <button aria-label={`${spriteLabels[r]} 第 ${c+1} 帧`} aria-pressed={cursor.paused && selected}
        data-frame={`${r}:${c}`} data-current={current === c} tabIndex={selected ? 0 : -1}
        onClick={() => select({ row: r, start: c, paused: true })} onKeyDown={e => move(e, r, c)}>
        <SpriteFrame sprite={sprite} row={r} start={c} thumbnail />
      </button>}</td>;
    })}
  </tr>;
});

const classic = [[1, 1920], [0, 620], [sleepRow, 2240], [1, 960]];
const full = rehearsals.flatMap(run => run.steps);
// Consecutive scenes share one full idle cycle at the handoff.
const solo = full.filter(([row], i) => row !== role.idle || full[i - 1]?.[0] !== row);
const together = stories.flatMap(run => run.steps);

export function SpritePreview({ sprite, title, status, disabled, onTrack, rehearse, onReplace, initialRow, onEditing }: {
  sprite: Sprite; title: string; status: string; disabled: boolean; onTrack: (row: number, track: Timing) => void; rehearse: boolean;
  onReplace: (row: number) => void; initialRow: number; onEditing: (editing: boolean) => void;
}) {
  const hasSleep = !!sprite.tracks[sleepRow];
  const companion = sprite.tracks.length === roleCount;
  const friends = sprite.pack === "friends-v1";
  const guide = useMemo(() => spriteGuide(sprite.tracks.length, sprite.pack), [sprite.tracks.length, sprite.pack]);
  const [category, setCategory] = useState(0);
  const [selectedStep, setSelectedStep] = useState<number[]>();
  const all = friends ? together : sprite.pack ? solo : companion ? full : classic;
  const sequences = friends ? stories : sprite.pack ? [...rehearsals, linkedPreview] : companion ? rehearsals : [];
  const [draft, setDraft] = useState<ChainDraft>();
  const editing = !!draft;
  useEffect(() => {
    if (!editing) return;
    onEditing(true);
    return () => onEditing(false);
  }, [editing, onEditing]);
  const [run, setRun] = useState(hasSleep && rehearse ? { steps: all, index: 0 } : null);
  const [unavailable, setUnavailable] = useState(false);
  const stopOnFailure = useCallback(() => {
    setRun(null); setSelectedStep(undefined); setUnavailable(true); setCursor({row: 0, start: 0, paused: false});
  }, []);
  const rehearsing = !!run;
  const [ready, setReady] = useState<{ run: typeof run; duration: number }>();
  const begin = useCallback((duration: number, schedule?: ScheduleEnd) => {
    if (!run || !schedule) return setReady({ run, duration });
    const { steps, index } = run;
    const last = index + 1 === steps.length;
    // A short preview beat should land before the next scene, not speed up or loop the source.
    schedule(Math.max(1800, steps[index][1], duration) + (last ? switchPause : 0), () => {
      setRun(last ? null : { steps, index: index + 1 });
    });
  }, [run]);
  useEffect(() => {
    if (!run || ready?.run !== run) return;
    const { steps, index } = run;
    const dwell = steps[index][1] || ready.duration;
    const last = index + 1 === steps.length;
    const timer = window.setTimeout(() => setRun(last ? null : { steps, index: index + 1 }), dwell);
    return () => window.clearTimeout(timer);
  }, [ready, run]);
  const [expanded, setExpanded] = useState(!sprite.pack);
  const [cursor, setCursor] = useState({ row: initialRow, start: 0, paused: false });
  const [frame, setFrame] = useState(0);
  const { start, paused } = cursor;
  const row = run ? run.steps[run.index][0] : cursor.row;
  function play(steps: number[][]) {
    setUnavailable(false);
    const last = steps === all ? undefined : steps[steps.length - 1];
    setSelectedStep(last);
    setCursor({ row: last?.[0] ?? 0, start: 0, paused: false });
    setRun({ steps, index: 0 });
  }
  const track = sprite.tracks[cursor.row];
  const count = track?.delays.length ?? 0;
  const variable = hasSleep || sprite.tracks.some(t => t.useIdle || t.delays.length !== sprite.columns);
  const first = track?.enter ?? 0, last = count - 1 - (track?.exit ?? 0);
  const width = sprite.columns;
  const lines = variable ? Array.from({ length: Math.ceil(count / width) }, (_, i) => ({ r: row, offset: i * width }))
    : sprite.tracks.map((_, r) => ({ r, offset: 0 }));
  function select(r?: number, step?: number[]) {
    setSelectedStep(step);
    setUnavailable(false); setRun(null); setCursor({ row: r ?? row, start: 0, paused: false });
    if (r !== undefined) setCategory(r < roleCount ? 0 : guide.categories.findIndex(c => c.name === actorOf(r)));
  }
  function pose(r: number) {
    return <button key={r} aria-pressed={r === row} disabled={draft?.deleting || draft?.steps.length === maxSteps} onClick={() => {
      if (!draft) return select(r);
      const next = [r, 0];
      setDraft({ ...draft, steps: [...draft.steps, next] });
      select(r, next);
    }}>{guide.clips[r].label}</button>;
  }
  const current = guide.clips[row];
  const step = run ? run.steps[run.index] : selectedStep;
  const editable = !draft && !run && !!track && category === 0;

  return <section className="pet-frame-preview" aria-label="动作预览" onKeyDown={event => {
    if (!draft || event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    event.currentTarget.querySelector<HTMLButtonElement>("[data-cancel-chain]")?.click();
  }}>
    <div className="pet-frame-layout">
      <div className="pet-sheet">
        <div className="pet-sheet-title">
          <h2>{title}</h2>
          {unavailable ? <p role="alert">扩展动作加载失败，请重新试播联动</p> : <p role="status">{status}</p>}
        </div>
        <SpriteFrame sprite={sprite} row={row} start={paused || start ? start : undefined} paused={paused} onFrame={run ? undefined : setFrame}
          pace={sprite.pack && rehearsing ? "story" : undefined} onReady={rehearsing ? begin : undefined} onUnavailable={stopOnFailure} />
        <div className="pet-transport">
          {run ? <button aria-label="停止连播" title="停止连播" onClick={() => select(row, step)}><Square /></button> :
            <button aria-label={paused ? "播放" : "暂停"} title={paused ? "播放" : "暂停"}
              onClick={() => setCursor({ row, start: count ? Math.min(frame, count - 1) : frame, paused: !paused })}>
              {paused ? <Play /> : <Pause />}
            </button>}
          <span>{friends && `${actorOf(row)} · `}{current.label}</span>
        </div>
        {run && <div className="pet-run-position">
          <progress className="pet-run-progress" aria-label="连播进度" max={run.steps.length} value={run.index + 1} />
          <span>{run.index + 1}/{run.steps.length}</span>
        </div>}
        {!draft && <p className="pet-action-info">{Array.from(guide.usage[row]).join("、") || "仅手动试播"}</p>}
      </div>
      <div className="pet-action-panel">
        {hasSleep && <SpriteChains storageKey={chainKey(sprite.tracks.length, sprite.pack)} clips={guide.clips} friends={friends}
          presets={sequences} all={all} row={row} step={step} playing={run?.steps} play={play} select={select}
          draft={draft} setDraft={setDraft} disabled={disabled} />}
        {companion && <div className="pet-action-heading">
          <h3><LayoutGrid aria-hidden="true" />动作库</h3>
          {sprite.pack && <div className="pet-categories" role="group" aria-label="动作分类">
            {guide.categories.map(({name, count}, i) => <button key={name} aria-pressed={category === i} onClick={() => setCategory(i)}>
              {name}<span>{count}</span></button>)}
          </div>}
        </div>}
        {companion ? <div className="pet-pose-groups">{guide.categories[category].groups.map(({ label, rows }) =>
          <div key={label} role="group" aria-label={`${label}动作`}><span>{label}</span><div>{rows.map(pose)}</div></div>
        )}</div> : (variable || !expanded) && <div className="pet-poses">{sprite.tracks.map((_, r) => pose(r))}</div>}
        {editable && <button className="pet-frame-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronRight aria-hidden="true" />逐帧预览 · {variable ? `${count} 帧` : `${width} 列 × ${sprite.tracks.length} 行`}
        </button>}
        {editable && expanded && <>
        <Duration key={`${row}:${track.duration}`} label={spriteLabels[row]} track={track} disabled={disabled} change={duration => onTrack(row, { ...track, duration })} />
        {!!(track.enter || track.exit) && <p>入场 {first} 帧 · 循环第 {first+1}–{last+1} 帧 · 退场 {track.exit ?? 0} 帧</p>}
        <div className="pet-poses">
          <button disabled={disabled} onClick={() => onReplace(row)}><Import />替换循环帧</button>
        </div>
        {paused && !track.useIdle && <div className="pet-poses">
          <button disabled={disabled || start > last || start === first} onClick={() => onTrack(row, setLoop(track, start, last))}>设为循环起点</button>
          <button disabled={disabled || start < first || start === last} onClick={() => onTrack(row, setLoop(track, first, start))}>设为循环终点</button>
          <button disabled={disabled || (!track.enter && !track.exit)} onClick={() => onTrack(row, setLoop(track, 0, count - 1))}>整段循环</button>
        </div>}
        <table className="pet-frames" aria-label="动作帧表">
          {!variable && <thead><tr><th scope="col">动作</th>{Array.from({ length: width }, (_, c) => <th key={c} scope="col">{c+1}</th>)}</tr></thead>}
          <tbody>{lines.map(({ r, offset }) => <FrameLine key={`${r}:${offset}`} sprite={sprite} variable={variable}
            r={r} offset={offset} cursor={cursor} select={setCursor}
            current={r === row && frame >= offset && frame < offset + width ? frame : -1} />)}</tbody>
        </table></>}
      </div>
    </div>
  </section>;
}
