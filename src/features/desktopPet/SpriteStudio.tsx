import { useEffect, useRef, useState } from "react";
import { ChevronRight, Copy, Download, Film, ImagePlus, Import, PawPrint, Sparkles, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { writeClipboardText } from "../threads/clipboard";
import { actionPrompt, columns, packSize, prepareSprite, rows, sheetSize, spriteFile, spriteLabels, spritePrompt, type Sprite } from "./sprite";
import { replaceLoop } from "./replaceLoop";
import { roleCount } from "./companion";
import { GifMaker, type GifSources } from "./GifMaker";
import type { Clip } from "./petRules";
import { SpritePreview } from "./SpritePreview";
import type { SpriteStore } from "./useSprite";
import { whiteDog } from "./whiteDog";
import type { SpritePack } from "./spriteTiming";

export function SpriteStudio({ clips, store, off, visible }: { clips: Clip[]; store: SpriteStore; off: boolean; visible: boolean }) {
  const [draft, setDraft] = useState<Sprite>();
  const [trial, setTrial] = useState(0);
  const [making, setMaking] = useState(false);
  const [sources, setSources] = useState<GifSources>([]);
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState("portrait");
  const [removing, setRemoving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const sample = useRef<AbortController | null>(null);
  useEffect(() => () => sample.current?.abort(), []);
  const importing = useRef<"portrait" | "sheet" | number>("portrait");
  const [editedRow, setEditedRow] = useState(0);
  const preview = draft ?? store.saved;
  const busy = loading || store.busy;
  if (!visible) return null;

  async function run(task: () => Promise<void>) {
    setLoading(true); setError(""); setStatus("");
    try { await task(); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }
  function pick(kind: "portrait" | "sheet" | number) {
    importing.current = kind;
    input.current?.click();
  }
  function tryPack(pack: SpritePack) {
    void run(async () => {
      const task = new AbortController();
      sample.current = task;
      const dog = await whiteDog(task.signal, pack);
      if (!task.signal.aborted) { setDraft(dog); setTrial(n => n + 1); }
    });
  }
  function commit(sprite: Sprite | undefined, active: boolean) {
    void run(async () => {
      await store.save(sprite, active);
      setDraft(undefined); setRemoving(false); setTrial(0);
      if (!active) setStatus(sprite ? "已切回 GIF" : "已移除精灵图");
    });
  }
  function download(sprite: Sprite) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(spriteFile(sprite));
    link.download = "xizhou-pet.png";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return <div className="pet-studio">
    <div className="pet-row">
      <h2><PawPrint aria-hidden="true" />内置角色</h2>
      <div className="pet-options">
        <button disabled={busy || removing || making} onClick={() => tryPack("white-v1")}>试用小白</button>
        <button className="pet-import" disabled={busy || removing || making} onClick={() => tryPack("friends-v1")}>试用双狗联动</button>
      </div>
    </div>
    <div className="pet-row">
      <h2><Sparkles aria-hidden="true" />AI 制作</h2>
      <select aria-label="制作方式" value={method} onChange={e => { setMethod(e.target.value); setStatus(""); }}>
        <option value="portrait">单张立绘 · 自动动效</option><option value="sheet">逐帧绘制 · {columns * rows.length} 格</option>
        <option value="pack">完整角色包 · {roleCount} 动作</option>
      </select>
    </div>
    <div className="pet-description">
      <input aria-label="角色描述" maxLength={600} placeholder="描述角色的外形、配色和特征" value={description}
        onChange={e => { setDescription(e.target.value); setStatus(""); }} />
      <button className="pet-import" disabled={busy || !description.trim()} onClick={() => run(async () => {
        await writeClipboardText(spritePrompt(description, method !== "portrait", method === "pack"));
        setStatus("已复制，返回会话粘贴并发送即可");
      })}><Copy />复制制作指令</button>
    </div>
    <p>将指令粘贴到已启用 image-gen 的会话。发送后生图渠道可能收费。</p>
    <div className="pet-row">
      <h2>本地制作</h2>
      <div className="pet-options">
        <button disabled={busy || removing || making} onClick={() => pick("portrait")}><ImagePlus />从立绘生成</button>
        <button disabled={busy || removing} aria-expanded={making} onClick={() => {
          setMaking(!making); setError(""); setStatus("");
        }}><Film />从 GIF 制作</button>
        <button className="pet-import" disabled={busy || removing || making} onClick={() => pick("sheet")}><Import />导入精灵图</button>
      </div>
    </div>
    <input hidden type="file" accept="image/png" ref={input} onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) void run(async () => {
        const target = importing.current;
        if (typeof target === "number") {
          if (!preview) throw new Error("请先选择角色");
          setDraft(await replaceLoop(preview, target, file));
          setEditedRow(target);
          setStatus(`已替换${spriteLabels[target]}循环帧，请预览后启用`);
        } else {
          setDraft(await prepareSprite(file, target));
          setEditedRow(0);
        }
        setTrial(0);
      });
    }} />
    {making ? <GifMaker sources={sources} clips={clips} onChange={setSources} onCancel={() => setMaking(false)}
      onPreview={sprite => { setDraft(sprite); setMaking(false); setTrial(0); setEditedRow(0); }} /> :
      <details className="pet-formats">
        <summary><ChevronRight aria-hidden="true" />图片规格</summary>
        <p>立绘：透明 PNG，最长边 2048 px，最多 8 MiB。</p>
        <p>精灵图：{sheetSize}、{packSize}、旧版 4 列或栖舟导出的 PNG，最多 32 MiB。</p>
        <p>循环帧：2048×256 透明 PNG，横排 8 格，最多 8 MiB。</p>
      </details>}
    {(error || store.error) && <p role="alert">{error || store.error}</p>}
    {busy ? <p role="status">处理中…</p> : status && <p role="status">{status}</p>}
    {!making && preview && <>
      <SpritePreview key={`${preview.pack}:${preview.columns}:${preview.tracks.map(t => t.delays.length).join()}:${trial}`} sprite={preview} rehearse={trial > 0}
        initialRow={draft && !trial && preview.tracks[editedRow] ? editedRow : 0}
        onReplace={pick} onPrompt={row => run(async () => {
          await writeClipboardText(actionPrompt(row, description));
          setStatus("已复制，请随指令附上角色参考图。生成后选择「替换循环帧」导入 2048×256 PNG");
        })}
        status={draft ? "尚未启用" : !store.active ? "已保存" : off ? "已选用，请在上方选择显示方式" : "使用中"} disabled={busy || removing}
        onTrack={(row, next) => {
          setStatus("");
          setDraft({ ...preview, tracks: preview.tracks.map((t, i) => i === row ? next : t) });
        }} />
      <footer>
        <button className="pet-export" onClick={() => download(preview)}><Download />导出 PNG</button>
        {draft ? <button disabled={busy} onClick={() => { setDraft(undefined); setError(""); setStatus(""); setTrial(0); }}>取消预览</button> : removing ? <>
          <p>仅删除本地副本，保留原文件。</p>
          <button disabled={busy} onClick={() => setRemoving(false)}>取消</button>
          <button disabled={busy} onClick={() => commit(undefined, false)}>确认移除</button>
        </> : <button disabled={busy} onClick={() => setRemoving(true)}><Trash2 />移除精灵图</button>}
        {!removing && (draft || !store.active ? <button className="pet-apply" disabled={busy} onClick={() => commit(preview, true)}>
          {draft && store.saved ? "替换并启用" : "启用精灵图"}</button> : <button disabled={busy} onClick={() => commit(preview, false)}>切回 GIF</button>)}
      </footer>
    </>}
  </div>;
}
