import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { APP_VERSION } from "../../appVersion";
import { errorMessage } from "../../shared/errors";

const REPOSITORY = "https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou";

interface Props {
  updates: ReturnType<typeof import("./useUpdateNotice").useUpdateNotice>;
  blockedReason: string;
  acquireRuntimeChange: () => () => void;
  onLater: () => void;
}

export function AboutPreferences({ updates, blockedReason, acquireRuntimeChange, onLater }: Props) {
  const { version, phase, progress, notes, date, autoCheck, autoDownload } = updates;
  const [received, total] = useSyncExternalStore(progress.subscribe, progress.getSnapshot);
  const [error, setError] = useState("");
  const downloading = phase === "downloading" || phase === "cancelling";
  const ready = phase === "ready" || phase === "installing";
  const checking = phase === "checking";
  const releaseUrl = REPOSITORY + "/releases/tag/v" + encodeURIComponent(version ?? "");
  const published = Number.isFinite(Date.parse(date)) ? new Date(date).toLocaleDateString("zh-CN") : "";
  const progressText = total ? Math.floor(received / total * 100) + "%" : (received / 1048576).toFixed(1) + " MB";
  function link(url: string, label: string) {
    return <a href={url} onClick={event => {
      event.preventDefault();
      setError("");
      void openUrl(url).catch(reason => setError(errorMessage(reason)));
    }}>{label}<ExternalLink aria-hidden="true" /></a>;
  }

  return <div className="preferences-section preferences-about">
    <h3>关于栖舟</h3>
    <p>栖舟：让想法有所栖，让行动有所舟。陪你把灵感变成作品。</p>
    <div className="preferences-group">
      <section className="preferences-runtime-card update-preferences-card">
        <header>
          <span>软件更新</span>
          <i>当前 v{APP_VERSION}</i>
          <i role="status" data-state={phase === "current" || ready ? "ready" : undefined}>
            {phase === "current" ? "已是最新版本" : downloading ? "正在下载 " + progressText : ready ? "已就绪" : ""}
          </i>
          <div className="update-actions">
            {ready ? <>
              <button className="secondary-button" disabled={phase === "installing"} onClick={onLater}>稍后</button>
              <button className="primary-button" disabled={!!blockedReason || phase === "installing"} onClick={() => void updates.install(acquireRuntimeChange)}>
                {phase === "installing" ? "正在安装…" : "重启更新"}
              </button>
            </> : downloading ?
              <button className="secondary-button" disabled={phase === "cancelling"} onClick={() => void updates.cancel()}>{phase === "cancelling" ? "正在取消…" : "取消下载"}</button>
              : <>
                <button className="secondary-button" disabled={checking} onClick={() => void updates.run("manual")}>{checking ? "检查中…" : "检查更新"}</button>
                {version && <button className="primary-button" disabled={checking} onClick={() => void updates.run("download")}>下载更新</button>}
              </>}
          </div>
        </header>
        {downloading && <progress aria-label="下载更新" value={total ? received : undefined} max={total || undefined} />}
        {phase === "ready" && <p>{blockedReason || "重启前请保存工作。选择稍后，更新包将保留到退出栖舟。"}</p>}
        {updates.error && <small className="update-preferences-error" role="alert">{updates.error}</small>}
        {version && <div className="update-release">
          <div className="preferences-about-row">
            <strong>新版本 v{version}</strong>
            <span>{published}</span>
            {link(releaseUrl, "完整说明")}
          </div>
          {notes && <p>{notes}</p>}
        </div>}
      </section>
    </div>
    <div className="preferences-group">
      <div className="preferences-toggle-row">
        <span>每天自动检查更新</span>
        <button type="button" role="switch" className="skill-enable-switch" aria-label="每天自动检查更新" aria-checked={autoCheck} onClick={() => updates.setAutoCheck(!autoCheck)}><span /></button>
      </div>
      <div className="preferences-toggle-row">
        <span>自动下载新版本</span>
        <button type="button" role="switch" className="skill-enable-switch" aria-label="自动下载新版本" disabled={!autoCheck} aria-checked={autoCheck && autoDownload} onClick={() => updates.setAutoDownload(!autoDownload)}><span /></button>
      </div>
    </div>
    <div className="preferences-about-row">{link(REPOSITORY, "项目仓库")}</div>
    {error && <small role="alert" className="update-preferences-error">{error}</small>}
  </div>;
}
