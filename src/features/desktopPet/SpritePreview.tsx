import { memo, useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { ChevronRight, Pause, Play } from "lucide-react";
import { sleepRow, spriteLabels, type Sprite } from "./sprite";
import { SpriteFrame } from "./SpriteFrame";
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

const sequence = [1, 0, sleepRow, 1];

export function SpritePreview({ sprite, status, disabled, onTrack, rehearse }: {
  sprite: Sprite; status: string; disabled: boolean; onTrack: (row: number, track: Timing) => void; rehearse: boolean;
}) {
  const hasSleep = !!sprite.tracks[sleepRow];
  const [step, setStep] = useState(hasSleep && rehearse ? 0 : -1);
  const rehearsing = step >= 0;
  const [ready, setReady] = useState(-1);
  const begin = useCallback(() => setReady(step), [step]);
  useEffect(() => {
    if (step < 0 || ready !== step) return;
    const timer = window.setTimeout(() => setStep(step === sequence.length - 1 ? -1 : step + 1),
      [1920, 620, 2240, 960][step]);
    return () => window.clearTimeout(timer);
  }, [ready, step]);
  const [expanded, setExpanded] = useState(true);
  const [cursor, setCursor] = useState({ row: 0, start: 0, paused: false });
  const [frame, setFrame] = useState(0);
  const { start, paused } = cursor;
  const row = rehearsing ? sequence[step] : cursor.row;
  const track = sprite.tracks[row];
  const count = track.delays.length;
  const variable = hasSleep || sprite.tracks.some(t => t.useIdle || t.delays.length !== sprite.columns);
  const first = track.enter ?? 0, last = count - 1 - (track.exit ?? 0);
  const width = sprite.columns;
  const lines = variable ? Array.from({ length: Math.ceil(count / width) }, (_, i) => ({ r: row, offset: i * width }))
    : sprite.tracks.map((_, r) => ({ r, offset: 0 }));

  return <section className="pet-frame-preview" aria-label="动作预览">
    <div className="pet-row">
      {rehearsing ? <h2>工作 · 休息 · 睡觉 · 唤醒</h2> : <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <ChevronRight aria-hidden="true" />逐帧预览 · {variable ? `${count} 帧` : `${width} 列 × ${sprite.tracks.length} 行`}
      </button>}
      <p>{status}</p>
    </div>
    <div className="pet-frame-layout" data-long={lines.length > 6}>
      <div className="pet-sheet">
        <SpriteFrame sprite={sprite} row={row} start={paused || start ? start : undefined} paused={paused} onFrame={setFrame}
          onReady={rehearsing ? begin : undefined} />
        {rehearsing ? <button onClick={() => setStep(-1)}><Pause />停止连播</button> :
        <button onClick={() => setCursor({ row, start: Math.min(frame, count - 1), paused: !paused })}>
          {paused ? <Play /> : <Pause />}{paused ? "播放" : "暂停"}
          <span aria-hidden="true">{spriteLabels[row]} {frame + 1}/{count}</span>
        </button>}
      </div>
      <div>
        {(variable || !expanded) && <div className="pet-poses">{sprite.tracks.map((_, r) =>
          <button key={r} aria-pressed={r === row} onClick={() => { setStep(-1); setCursor({ row: r, start: 0, paused: false }); }}>{spriteLabels[r]}</button>)}
          {hasSleep && !rehearsing && <button onClick={() => {
            setCursor({ row: 0, start: 0, paused: false }); setReady(-1); setStep(0);
          }}><Play />动作连播</button>}</div>}
        {!rehearsing && <Duration key={`${row}:${track.duration}`} label={spriteLabels[row]} track={track} disabled={disabled} change={duration => onTrack(row, { ...track, duration })} />}
        {!rehearsing && !!(track.enter || track.exit) && <p>入场 {first} 帧 · 循环第 {first+1}–{last+1} 帧 · 退场 {track.exit ?? 0} 帧</p>}
        {paused && !track.useIdle && <div className="pet-poses">
          <button disabled={disabled || start > last || start === first} onClick={() => onTrack(row, setLoop(track, start, last))}>设为循环起点</button>
          <button disabled={disabled || start < first || start === last} onClick={() => onTrack(row, setLoop(track, first, start))}>设为循环终点</button>
          <button disabled={disabled || (!track.enter && !track.exit)} onClick={() => onTrack(row, setLoop(track, 0, count - 1))}>整段循环</button>
        </div>}
        {!rehearsing && expanded && <table className="pet-frames" aria-label="动作帧表">
          {!variable && <thead><tr><th scope="col">动作</th>{Array.from({ length: width }, (_, c) => <th key={c} scope="col">{c+1}</th>)}</tr></thead>}
          <tbody>{lines.map(({ r, offset }) => <FrameLine key={`${r}:${offset}`} sprite={sprite} variable={variable}
            r={r} offset={offset} cursor={cursor} select={setCursor}
            current={r === row && frame >= offset && frame < offset + width ? frame : -1} />)}</tbody>
        </table>}
      </div>
    </div>
  </section>;
}
