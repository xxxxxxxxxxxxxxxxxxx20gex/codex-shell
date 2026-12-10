import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { APP_VERSION } from "../../appVersion";
import { errorMessage } from "../../shared/errors";

const GITHUB = "https://github.com/xxxxxxxxxxxxxxxxxxx20gex";

export function AboutPreferences() {
  const [error, setError] = useState("");
  async function open(url: string) {
    setError("");
    try { await openUrl(url); }
    catch (value) { setError(errorMessage(value)); }
  }
  return <div className="preferences-section preferences-about">
    <h3>关于栖舟</h3>
    <p>v{APP_VERSION}</p>
    <p>个人桌面智能体工作台</p>
    <a href={GITHUB} onClick={(event) => { event.preventDefault(); void open(GITHUB); }}>作者 GitHub</a>
    <a href={`${GITHUB}/codex-shell`} onClick={(event) => { event.preventDefault(); void open(`${GITHUB}/codex-shell`); }}>项目仓库</a>
    {error && <small role="alert" className="update-preferences-error">{error}</small>}
  </div>;
}
