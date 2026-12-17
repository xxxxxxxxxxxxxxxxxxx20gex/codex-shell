import { memo, useState, type KeyboardEvent } from "react";
import { ChevronRight, Pause, Play } from "lucide-react";
import { rows, type Sprite } from "./sprite";
import { SpriteFrame } from "./SpriteFrame";
import { maxDuration, minimumDuration, originalDuration, type Timing } from "./spriteTiming";

function Duration({ label, track, disabled, change }: {
  label: string; track: Timing; disabled: boolean; change: (duration: number) => void;
}) {
  const original = originalDuration(track.delays);
  const [seconds, setSeconds] = useState(String(track.duration / 1000));
  const duration = Math.round(Number(seconds) * 1000);
  const min = minimumDuration(track.delays);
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
    if (c < 0 || c >= count || r < 0 || r >= rows.length) return;
    event.currentTarget.closest("table")?.querySelector<HTMLButtonElement>(`[data-frame="${r}:${c}"]`)?.focus();
    select({ row: r, start: c, paused: true });
  }
  return <tr>
    <th scope="row">{variable ? `${offset+1}–${Math.min(offset+width,count)}` :
      <button aria-pressed={r === cursor.row} onClick={() => select({ row: r, start: 0, paused: false })}>{rows[r].label}</button>}</th>
    {Array.from({ length: width }, (_, i) => {
      const c = offset + i;
      const selected = cursor.row === r && cursor.start === c;
      return <td key={c}>{c < count && <button aria-label={`${rows[r].label} 第 ${c+1} 帧`} aria-pressed={cursor.paused && selected}
        data-frame={`${r}:${c}`} data-current={current === c} tabIndex={selected ? 0 : -1}
        onClick={() => select({ row: r, start: c, paused: true })} onKeyDown={e => move(e, r, c)}>
        <SpriteFrame sprite={sprite} row={r} start={c} thumbnail />
      </button>}</td>;
    })}
  </tr>;
});

export function SpritePreview({ sprite, status, disabled, onDuration }: {
  sprite: Sprite; status: string; disabled: boolean; onDuration: (row: number, duration: number) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [cursor, setCursor] = useState({ row: 0, start: 0, paused: false });
  const [frame, setFrame] = useState(0);
  const { row, start, paused } = cursor;
  const track = sprite.tracks[row];
  const count = track.delays.length;
  const variable = sprite.tracks.some(t => t.useIdle || t.delays.length !== sprite.columns);
  const width = sprite.columns;
  const lines = variable ? Array.from({ length: Math.ceil(count / width) }, (_, i) => ({ r: row, offset: i * width }))
    : rows.map((_, r) => ({ r, offset: 0 }));

  return <section className="pet-frame-preview" aria-label="动作预览">
    <div className="pet-row">
      <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <ChevronRight aria-hidden="true" />逐帧预览 · {variable ? `${count} 帧` : `${width} 列 × ${rows.length} 行`}
      </button>
      <p>{status}</p>
    </div>
    <div className="pet-frame-layout" data-long={lines.length > 6}>
      <div className="pet-sheet">
        <SpriteFrame sprite={sprite} row={row} start={start} paused={paused} onFrame={setFrame} />
        <button onClick={() => setCursor({ row, start: frame, paused: !paused })}>
          {paused ? <Play /> : <Pause />}{paused ? "播放" : "暂停"}
          <span aria-hidden="true">{rows[row].label} {frame + 1}/{count}</span>
        </button>
      </div>
      <div>
        {(variable || !expanded) && <div className="pet-poses">{rows.map(({ label }, r) =>
          <button key={label} aria-pressed={r === row} onClick={() => setCursor({ row: r, start: 0, paused: false })}>{label}</button>)}</div>}
        <Duration key={`${row}:${track.duration}`} label={rows[row].label} track={track} disabled={disabled} change={ms => onDuration(row, ms)} />
        {expanded && <table className="pet-frames" aria-label="动作帧表">
          {!variable && <thead><tr><th scope="col">动作</th>{Array.from({ length: width }, (_, c) => <th key={c} scope="col">{c+1}</th>)}</tr></thead>}
          <tbody>{lines.map(({ r, offset }) => <FrameLine key={`${r}:${offset}`} sprite={sprite} variable={variable}
            r={r} offset={offset} cursor={cursor} select={setCursor}
            current={r === row && frame >= offset && frame < offset + width ? frame : -1} />)}</tbody>
        </table>}
      </div>
    </div>
  </section>;
}
