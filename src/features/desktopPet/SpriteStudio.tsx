import { useRef, useState } from "react";
import { Copy, Download, ImagePlus, Import, Sparkles, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { writeClipboardText } from "../threads/clipboard";
import { prepareSprite, rows, spritePrompt, type Sprite } from "./sprite";
import { SpriteFrame } from "./SpriteFrame";
import sealUrl from "./seal.png";
import type { SpriteStore } from "./useSprite";

export function SpriteStudio({ store, off, visible }: { store: SpriteStore; off: boolean; visible: boolean }) {
  const [draft, setDraft] = useState<Sprite>();
  const [row, setRow] = useState(0);
  const [description, setDescription] = useState("");
  const [sheet, setSheet] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const importing = useRef<"portrait" | "sheet">("portrait");
  const preview = draft ?? store.saved;
  const busy = loading || store.busy;
  if (!visible) return null;

  async function run(task: () => Promise<void>) {
    setLoading(true); setError(""); setStatus("");
    try { await task(); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  }
  function pick(kind: "portrait" | "sheet") {
    importing.current = kind;
    input.current?.click();
  }
  function commit(sprite: Sprite | undefined, active: boolean) {
    void run(async () => {
      await store.save(sprite, active);
      setDraft(undefined); setRemoving(false);
      setStatus(active ? off ? "已选用精灵图，请在上方选择显示方式" : "已启用精灵图" : "已切回 GIF");
    });
  }
  function download(sprite: Sprite) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(sprite.png);
    link.download = "xizhou-pet.png";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return <div className="pet-studio">
    <div className="pet-row">
      <h2><Sparkles aria-hidden="true" />AI 制作</h2>
      <select aria-label="制作方式" value={sheet ? "sheet" : "portrait"} onChange={e => { setSheet(e.target.value === "sheet"); setStatus(""); }}>
        <option value="portrait">单张立绘 · 自动动效</option><option value="sheet">逐帧绘制 · 24 格</option>
      </select>
    </div>
    <div className="pet-description">
      <input aria-label="角色描述" maxLength={600} placeholder="描述原创角色，例如：戴着橘色围巾的灰蓝小海豹" value={description}
        onChange={e => { setDescription(e.target.value); setStatus(""); }} />
      <button className="pet-import" disabled={busy || !description.trim()} onClick={() => run(async () => {
        await writeClipboardText(spritePrompt(description, sheet));
        setStatus("已复制，返回会话粘贴并发送即可");
      })}><Copy />复制制作指令</button>
    </div>
    <p>将指令粘贴到已启用 image-gen 的会话。发送后生图渠道可能收费。</p>
    <div className="pet-row">
      <h2>本地制作</h2>
      <div className="pet-options">
        <button disabled={busy || removing} onClick={() => run(async () => {
          const result = await fetch(sealUrl, { signal: AbortSignal.timeout(12000) });
          if (!result.ok) throw new Error("无法读取内置示例");
          setDraft(await prepareSprite(await result.blob(), "stored"));
          setRow(0);
        })}>试用小海豹</button>
        <button disabled={busy || removing} onClick={() => pick("portrait")}><ImagePlus />从立绘生成</button>
        <button className="pet-import" disabled={busy || removing} onClick={() => pick("sheet")}><Import />导入精灵图</button>
      </div>
    </div>
    <input hidden type="file" accept="image/png" ref={input} onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) void run(async () => {
        setDraft(await prepareSprite(file, importing.current));
        setRow(0);
      });
    }} />
    <p>透明 PNG，最多 8 MiB。立绘最长边 2048 px，精灵图 1024 × 1536（4 列 × 6 行）。</p>
    {(error || store.error) && <p role="alert">{error || store.error}</p>}
    {busy ? <p role="status">处理中…</p> : status && <p role="status">{status}</p>}
    {preview && <>
      <div className="pet-sheet">
        <SpriteFrame sprite={preview} row={row} />
        <div>
          <p>{draft ? "预览 · 尚未启用" : store.active ? "使用中" : "已保存"}</p>
          <div className="pet-poses" role="group" aria-label="动作预览">
            {rows.map(({label}, i) => <button key={label} aria-pressed={i===row} onClick={() => setRow(i)}>{label}</button>)}
          </div>
          <button onClick={() => download(preview)}><Download />导出 PNG</button>
        </div>
      </div>
      <footer>
        {draft ? <button disabled={busy} onClick={() => { setDraft(undefined); setError(""); }}>取消预览</button> : removing ? <>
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
