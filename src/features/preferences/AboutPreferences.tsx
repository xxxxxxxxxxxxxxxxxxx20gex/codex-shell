import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { APP_VERSION } from "../../appVersion";
import { errorMessage } from "../../shared/errors";

const REPOSITORY = "https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou";

export function AboutPreferences() {
  const [error, setError] = useState("");
  async function open() {
    setError("");
    try { await openUrl(REPOSITORY); }
    catch (value) { setError(errorMessage(value)); }
  }
  return <div className="preferences-section preferences-about">
    <h3>关于栖舟</h3>
    <div className="preferences-about-row">
      <span>v{APP_VERSION}</span>
      <a href={REPOSITORY} onClick={(event) => { event.preventDefault(); void open(); }}>项目仓库<ExternalLink aria-hidden="true" /></a>
    </div>
    <p>栖舟：让想法有所栖，让行动有所舟。陪你把灵感变成作品。</p>
    {error && <small role="alert" className="update-preferences-error">{error}</small>}
  </div>;
}
