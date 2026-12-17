import { useEffect, useRef, useState } from "react";
import { ChevronDown, FolderOpen, X } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { gifSprite } from "./gifSprite";
import { PetPicker } from "./PetGallery";
import { gifBlob } from "./PetImage";
import { clipLabel, type Clip } from "./petRules";
import { rows, type Sprite } from "./sprite";
import { maxFrames } from "./spriteTiming";

export type GifSources = (File | Clip | undefined)[];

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

  function assign(row: number, source?: Clip | File) {
    const next = [...sources];
    next[row] = source;
    onChange(next);
    setError("");
  }
  async function create() {
    if (!sources[0]) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setError("");
    try {
      const files: Blob[] = [];
      for (let i = 0; i < rows.length; i++) {
        controller.signal.throwIfAborted();
        const source = sources[i];
        files.push(!source ? files[0] : source instanceof File ? source : await gifBlob(source.name));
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
      const source = sources[i];
      const name = source instanceof File ? source.name : source ? clipLabel(source) : "";
      return <div key={label} className="pet-gif-source">
        <span>{label}</span>
        <button disabled={busy} className="pet-slot-choice" aria-label={`${label}：从表情库选择`} title={name}
          onClick={() => setPicker(i)}><span>{name || (i ? "沿用待机" : "从表情库选择")}</span><ChevronDown /></button>
        <button disabled={busy} aria-label={`${label}：选择本地 GIF`} onClick={() => {
          target.current = i;
          input.current?.click();
        }}><FolderOpen />本地 GIF</button>
        {source && <button disabled={busy} aria-label={`清除${label}素材`} title="清除素材" onClick={() => assign(i)}><X /></button>}
      </div>;
    })}
    {picker !== undefined && <PetPicker clips={clips} title={`选择${rows[picker].label}动作`} role="" reserved={0}
      value={sources[picker] && !(sources[picker] instanceof File) ? [sources[picker].name] : []}
      onCancel={() => setPicker(undefined)} onSave={names => {
        assign(picker, clips.find(clip => clip.name === names?.[0]));
        setPicker(undefined);
      }} />}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button onClick={() => { task.current?.abort(); onCancel(); }}>取消</button>
      <button className="pet-apply" disabled={busy || !sources[0]} onClick={create}>{busy ? "正在逐帧读取…" : "生成预览"}</button>
    </footer>
  </div>;
}
