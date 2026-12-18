import { useEffect, useRef, useState } from "react";
import { ChevronDown, FolderOpen, X } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { gifSprite } from "./gifSprite";
import { PetPicker } from "./PetGallery";
import { gifBlob } from "./PetImage";
import { clipLabel, type Clip } from "./petRules";
import { rows, type Sprite } from "./sprite";
import { maxFrames } from "./spriteTiming";

export type GifSources = (File | string | undefined)[];

export function GifMaker({ clips, sources, onChange, onCancel, onPreview }: {
  clips: Clip[]; sources: GifSources; onChange: (next: GifSources) => void;
  onCancel: () => void; onPreview: (sprite: Sprite) => void;
}) {
  const [picker, setPicker] = useState<number>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef(0);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);

  const selected = sources.map(source => typeof source === "string" ? clips.find(clip => clip.name === source) : source);
  const missing = sources.some((source, i) => source && !selected[i]);
  const canCreate = !!selected[0] && !missing && !busy;

  function assign(row: number, source?: string | File) {
    const next = [...sources];
    next[row] = source;
    onChange(next);
    setError("");
  }
  async function create() {
    if (!canCreate) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    try {
      const files: Blob[] = [];
      for (let i = 0; i < rows.length; i++) {
        controller.signal.throwIfAborted();
        const source = selected[i];
        if (!source) files.push(files[0]);
        else if (source instanceof File) files.push(source);
        else files.push(await gifBlob(source.name));
      }
      const sprite = await gifSprite(files, controller.signal);
      if (!controller.signal.aborted) onPreview(sprite);
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorMessage(reason));
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return <div className="pet-gif-maker">
    <p>先选待机动作，留空的动作沿用待机。每个 GIF 最多 2 MiB，六项合计最多 {maxFrames} 帧。</p>
    <input ref={input} hidden type="file" accept="image/gif" onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) assign(target.current, file);
    }} />
    {rows.map(({ label }, i) => {
      const source = selected[i];
      let name = i ? "沿用待机" : "从表情库选择";
      if (source) name = source instanceof File ? source.name : clipLabel(source);
      else if (sources[i]) name = "素材已删除，请重选或清除";
      return <div key={label} className="pet-gif-source">
        <span>{label}</span>
        <button disabled={busy} className="pet-slot-choice" aria-label={`${label}：从表情库选择`} title={name}
          onClick={() => setPicker(i)}><span>{name}</span><ChevronDown /></button>
        <button disabled={busy} aria-label={`${label}：选择本地 GIF`} onClick={() => {
          target.current = i;
          input.current?.click();
        }}><FolderOpen />本地 GIF</button>
        {sources[i] && <button disabled={busy} aria-label={`清除${label}素材`} title="清除素材" onClick={() => assign(i)}><X /></button>}
      </div>;
    })}
    {picker !== undefined && <PetPicker clips={clips} title={`选择${rows[picker].label}动作`} role="" reserved={0}
      value={selected[picker] && typeof sources[picker] === "string" ? [sources[picker]] : []}
      onCancel={() => setPicker(undefined)} onSave={names => {
        assign(picker, names?.[0]);
        setPicker(undefined);
      }} />}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button onClick={() => { task.current?.abort(); onCancel(); }}>取消</button>
      <button className="pet-apply" disabled={!canCreate} onClick={create}>{busy ? "正在逐帧读取…" : "生成预览"}</button>
    </footer>
  </div>;
}
