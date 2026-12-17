import { useState, type KeyboardEvent } from "react";
import { ChevronRight, Pause, Play } from "lucide-react";
import { rows, type Sprite } from "./sprite";
import { SpriteFrame } from "./SpriteFrame";

export function SpritePreview({ sprite, status }: { sprite: Sprite; status: string }) {
  const [expanded, setExpanded] = useState(true);
  const [cursor, setCursor] = useState({ row: 0, start: 0, paused: false });
  const [frame, setFrame] = useState(0);
  const { row, start, paused } = cursor;
  const frames = Array.from({ length: sprite.columns }, (_, i) => i);

  function move(event: KeyboardEvent<HTMLButtonElement>, r: number, c: number) {
    switch (event.key) {
      case "ArrowUp": r--; break;
      case "ArrowDown": r++; break;
      case "ArrowLeft": c--; break;
      case "ArrowRight": c++; break;
      default: return;
    }
    event.preventDefault();
    if (c < 0 || c >= sprite.columns || r < 0 || r >= rows.length) return;
    const cell = event.currentTarget.closest("table")?.rows[r + 1].cells[c + 1];
    cell?.querySelector("button")?.focus();
    setCursor({ row: r, start: c, paused: true });
  }

  return <section className="pet-frame-preview" aria-label="动作预览">
    <div className="pet-row">
      <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <ChevronRight aria-hidden="true" />逐帧预览 · {sprite.columns} 列 × {rows.length} 行
      </button>
      <p>{status}</p>
    </div>
    <div className="pet-frame-layout">
      <div className="pet-sheet">
        <SpriteFrame sprite={sprite} row={row} start={start} paused={paused} onFrame={setFrame} />
        <button onClick={() => setCursor({ row, start: frame, paused: !paused })}>
          {paused ? <Play /> : <Pause />}{paused ? "播放" : "暂停"}
          <span aria-hidden="true">{rows[row].label} {frame + 1}/{sprite.columns}</span>
        </button>
      </div>
      {expanded ? <table className="pet-frames" aria-label="动作帧表">
        <thead><tr><th scope="col">动作</th>{frames.map(c => <th key={c} scope="col">{c+1}</th>)}</tr></thead>
        <tbody>{rows.map(({ label }, r) => <tr key={label}>
          <th scope="row"><button aria-pressed={r === row} onClick={() => setCursor({ row: r, start: 0, paused: false })}>{label}</button></th>
          {frames.map(c => <td key={c}>
            <button aria-label={`${label} 第 ${c+1} 帧`} aria-pressed={paused && row === r && start === c}
              data-current={row === r && frame === c} tabIndex={row === r && start === c ? 0 : -1}
              onClick={() => setCursor({ row: r, start: c, paused: true })} onKeyDown={e => move(e, r, c)}>
              <SpriteFrame sprite={sprite} row={r} start={c} thumbnail />
            </button>
          </td>)}
        </tr>)}</tbody>
      </table> : <div className="pet-poses">{rows.map(({ label }, r) =>
        <button key={label} aria-pressed={r === row} onClick={() => setCursor({ row: r, start: 0, paused: false })}>{label}</button>)}</div>}
    </div>
  </section>;
}
