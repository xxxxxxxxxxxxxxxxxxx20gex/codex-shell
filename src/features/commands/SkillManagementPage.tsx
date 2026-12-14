import { useEffect, useState } from "react";
import { BookOpen, KeyRound, MapPin, Search, Sparkles } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import "./CommandPanels.css";
import "./ExtensionManagement.css";
import { SkillDetailDialog } from "./SkillDetailDialog";

const PROJECT_DOCS_DESCRIPTION = "维护项目文档与索引，清理重复内容，对齐代码和当前状态。";

const CREDENTIAL_DESCRIPTION = "按授权保存和复用本机凭证，使用独立的明文凭证文件。";

const AMAP_DESCRIPTION = "查询地点、路线和天气，绘制带时间表的真实地图行程图。";

interface Props {
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  revision: number;
  codexHome: string;
  setEnabled: (path: string, enabled: boolean) => Promise<boolean>;
  onClose: () => void;
  onChanged?: () => void;
  readSkillContent?: (path: string) => Promise<string>;
  onOpenSkillPath?: (path: string) => Promise<void>;
}

export function SkillManagementPage({ loadSkills, revision, codexHome, setEnabled, onClose, onChanged, readSkillContent, onOpenSkillPath }: Props) {
  const [skills, setSkills] = useState<SkillMetadata[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<SkillMetadata | null>(null);
  const [content, setContent] = useState("");
  const [contentError, setContentError] = useState("");
  const [contentLoading, setContentLoading] = useState(false);
  useEffect(() => {
    let active = true;
    void loadSkills(true).then((items) => { if (active) { setSkills(items); setLoadError(""); } }).catch((value) => { if (active) setLoadError(errorMessage(value)); });
    return () => { active = false; };
  }, [loadSkills, revision, refresh]);
  useEffect(() => {
    if (!selected?.path || !readSkillContent) return;
    let active = true;
    setContent(""); setContentError(""); setContentLoading(true);
    void readSkillContent(selected.path).then((text) => { if (active) setContent(text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")); })
      .catch((value) => { if (active) setContentError(errorMessage(value)); })
      .finally(() => { if (active) setContentLoading(false); });
    return () => { active = false; };
  }, [readSkillContent, selected]);
  async function toggle(skill: SkillMetadata) {
    setBusy(true);
    setError("");
    try {
      const enabled = await setEnabled(skill.path, !skill.enabled);
      setSkills((items) => items.map((item) => item.path === skill.path ? { ...item, enabled } : item));
      setSkills(await loadSkills(true));
      if (enabled === skill.enabled) setError("配置已保存，但有效状态受上层策略限制。");
    } catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function install() {
    setBusy(true); setError("");
    try {
      const selected = await open({ directory: true, multiple: false, title: "选择包含 SKILL.md 的 Skill 目录" });
      if (typeof selected !== "string") return;
      await invoke("install_local_skill", { source: selected });
      onChanged?.(); setRefresh((value) => value + 1);
    }
    catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function installBuiltin(command: "install_builtin_skill" | "install_builtin_cs_docs" | "install_builtin_amap" | "install_builtin_project_docs" | "install_builtin_credentials") {
    setBusy(true); setError("");
    try {
      const path = await invoke<string>(command);
      try {
        if (await setEnabled(path, false)) setError("技能已安装，但有效状态仍为启用，请检查上层配置。");
      } catch (value) {
        setError(`技能已安装，但默认关闭失败，请检查开关状态：${errorMessage(value)}`);
      }
      onChanged?.(); setRefresh((value) => value + 1);
    } catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function uninstall(skill: SkillMetadata) {
    if (skill.scope !== "user" || skill.pluginId) return;
    setBusy(true); setError("");
    try {
      await invoke<string>("uninstall_local_skill", { path: skill.path });
      onChanged?.(); setRefresh((value) => value + 1);
    }
    catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  const root = `${codexHome.split("\\").join("/").replace(/\/$/, "").toLowerCase()}/skills/`;
  const builtinImage = (skill: SkillMetadata) => Boolean(codexHome) && !skill.pluginId && skill.scope === "user" && skill.path.split("\\").join("/").toLowerCase() === root + "image-gen/skill.md";
  const builtinDocs = (skill: SkillMetadata) => Boolean(codexHome) && !skill.pluginId && skill.scope === "user" && skill.path.split("\\").join("/").toLowerCase() === root + "cs-docs/skill.md";
  const builtinAmap = (skill: SkillMetadata) => Boolean(codexHome) && !skill.pluginId && skill.scope === "user" && skill.path.split("\\").join("/").toLowerCase() === root + "amap/skill.md";
  const builtinProjectDocs = (skill: SkillMetadata) => Boolean(codexHome) && !skill.pluginId && skill.scope === "user" && skill.path.split("\\").join("/").toLowerCase() === root + "project-management-docs/skill.md";
  const builtinCredentials = (skill: SkillMetadata) => Boolean(codexHome) && !skill.pluginId && skill.scope === "user" && skill.path.split("\\").join("/").toLowerCase() === root + "local-credential-memory/skill.md";
  const officialDocs = (skill: SkillMetadata) => skill.name === "openai-docs";
  const groupOf = (skill: SkillMetadata) => builtinDocs(skill) ? "系统" : builtinImage(skill) || builtinAmap(skill) || builtinProjectDocs(skill) || builtinCredentials(skill) ? "栖舟内置" : skill.scope === "user" ? "个人" : "系统";
  const normalized = query.trim().toLocaleLowerCase();
  const filtered = normalized ? skills.filter((skill) => `${builtinCredentials(skill) ? `凭证管理 local-credential-memory ${CREDENTIAL_DESCRIPTION}` : ""} ${builtinProjectDocs(skill) ? `项目文档管理 project-management-docs ${PROJECT_DOCS_DESCRIPTION}` : ""} ${builtinImage(skill) ? "兔子生图" : ""} ${builtinAmap(skill) ? `高德地图 amap 测量距离 ${AMAP_DESCRIPTION}` : ""} ${builtinDocs(skill) ? "栖舟文档 CS 文档 Codex Shell 文档" : ""} ${officialDocs(skill) ? "OpenAI 官方文档" : ""} ${skill.name} ${skill.interface?.displayName || ""} ${skill.interface?.shortDescription || ""} ${skill.description}`.toLocaleLowerCase().includes(normalized)) : skills;
  const showBuiltinImage = !skills.some(builtinImage) && (!query.trim() || "兔子生图 image-gen 通过兔子渠道生成商品图、海报和场景图片。".toLowerCase().includes(query.trim().toLowerCase()));
  const showBuiltinDocs = !skills.some(builtinDocs) && (!query.trim() || "栖舟文档 CS 文档 cs-docs Codex Shell 文档 实现 开发".toLowerCase().includes(query.trim().toLowerCase()));
  const showBuiltinAmap = !skills.some(builtinAmap) && (!normalized || `高德地图 amap 测量距离 ${AMAP_DESCRIPTION}`.toLowerCase().includes(normalized));
  const showBuiltinProjectDocs = !skills.some(builtinProjectDocs) && (!normalized || `项目文档管理 project-management-docs ${PROJECT_DOCS_DESCRIPTION}`.toLowerCase().includes(normalized));
  const showBuiltinCredentials = !skills.some(builtinCredentials) && (!normalized || `凭证管理 local-credential-memory ${CREDENTIAL_DESCRIPTION}`.toLowerCase().includes(normalized));
  const selectedState = skills.find((skill) => skill.path === selected?.path) || selected;
  return <div className="workspace-page skill-management-page extension-catalog">
    <div className="workspace-page-content">
    <header className="skill-management-header"><div><h1>技能</h1></div><div><button type="button" disabled={busy} onClick={() => void install()}>从目录安装</button><button type="button" onClick={onClose}>返回会话</button></div></header>
    <div className="skill-management-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索技能" /></div>
    {error && !selectedState && <p className="error" role="alert">{error}</p>}
    {loadError && <p className="error" role="alert">{loadError}</p>}
    {["栖舟内置", "个人", "系统"].map((group) => {
      const items = filtered.filter((skill) => !skill.pluginId && groupOf(skill) === group).sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.path.localeCompare(b.path, "en"));
      const rows: (SkillMetadata | "image-gen" | "amap" | "cs-docs" | "project-management-docs" | "local-credential-memory")[] = group === "栖舟内置"
        ? [items.find(builtinImage) ?? (showBuiltinImage ? "image-gen" : null), items.find(builtinAmap) ?? (showBuiltinAmap ? "amap" : null), items.find(builtinProjectDocs) ?? (showBuiltinProjectDocs ? "project-management-docs" : null), items.find(builtinCredentials) ?? (showBuiltinCredentials ? "local-credential-memory" : null)].filter((item): item is SkillMetadata | "image-gen" | "amap" | "project-management-docs" | "local-credential-memory" => item !== null)
        : group === "系统"
          ? [...(items.find(builtinDocs) ? [items.find(builtinDocs)!] : showBuiltinDocs ? ["cs-docs" as const] : []), ...items.filter((skill) => !builtinDocs(skill))]
          : items;
      if (!items.length && !(group === "栖舟内置" && (showBuiltinImage || showBuiltinAmap || showBuiltinProjectDocs || showBuiltinCredentials)) && !(group === "系统" && showBuiltinDocs)) return null;
      return <section className="skill-management-section" aria-label={group} key={group}><h2>{group}</h2>
        {rows.map((skill) => {
          if (skill === "image-gen") return <article key="image-gen" className="skill-management-card"><span className="skill-management-icon"><Sparkles aria-hidden="true" /></span><div><strong>兔子生图</strong><p>通过兔子渠道生成商品图、海报和场景图片。</p></div><span className="skill-management-actions"><button type="button" className="skill-management-toggle" disabled={busy} onClick={() => void installBuiltin("install_builtin_skill")}>安装</button></span></article>;
          if (skill === "amap") return <article key="amap" className="skill-management-card"><span className="skill-management-icon"><MapPin aria-hidden="true" /></span><div><strong>高德地图</strong><p>{AMAP_DESCRIPTION}</p></div><span className="skill-management-actions"><button type="button" className="skill-management-toggle" disabled={busy} onClick={() => void installBuiltin("install_builtin_amap")}>安装</button></span></article>;
          if (skill === "project-management-docs") return <article key="project-management-docs" className="skill-management-card"><span className="skill-management-icon"><BookOpen aria-hidden="true" /></span><div><strong>项目文档管理</strong><p>{PROJECT_DOCS_DESCRIPTION}</p></div><span className="skill-management-actions"><button type="button" className="skill-management-toggle" disabled={busy} onClick={() => void installBuiltin("install_builtin_project_docs")}>安装</button></span></article>;
          if (skill === "local-credential-memory") return <article key="local-credential-memory" className="skill-management-card"><span className="skill-management-icon"><KeyRound aria-hidden="true" /></span><div><strong>凭证管理</strong><p>{CREDENTIAL_DESCRIPTION}</p></div><span className="skill-management-actions"><button type="button" className="skill-management-toggle" disabled={busy} onClick={() => void installBuiltin("install_builtin_credentials")}>安装</button></span></article>;
          if (skill === "cs-docs") return <article key="cs-docs" className="skill-management-card"><span className="skill-management-icon"><BookOpen aria-hidden="true" /></span><div><strong>栖舟文档</strong><p>说明栖舟当前实现、配置、开发流程和能力边界。</p></div><span className="skill-management-actions"><button type="button" className="skill-management-toggle" disabled={busy} onClick={() => void installBuiltin("install_builtin_cs_docs")}>安装</button></span></article>;
          const relative = skill.path.split("\\").join("/").toLowerCase();
          const owned = codexHome && relative.startsWith(root) && /^[^/.][^/]*\/skill\.md$/.test(relative.slice(root.length));
          const scopeLabel = skill.scope === "repo" ? "项目" : skill.scope === "admin" ? "管理员" : null;
          return <article className={`skill-management-card ${!skill.enabled ? "disabled" : ""}`} key={skill.path}>
            <button type="button" className="skill-management-main" disabled={!readSkillContent} onClick={() => { setError(""); setSelected(skill); }}><span className="skill-management-icon">{builtinCredentials(skill) ? <KeyRound aria-hidden="true" /> : builtinDocs(skill) || builtinProjectDocs(skill) || officialDocs(skill) ? <BookOpen aria-hidden="true" /> : builtinAmap(skill) ? <MapPin aria-hidden="true" /> : <Sparkles aria-hidden="true" />}</span><span><strong>{builtinCredentials(skill) ? "凭证管理" : builtinProjectDocs(skill) ? "项目文档管理" : builtinImage(skill) ? "兔子生图" : builtinDocs(skill) ? "栖舟文档" : builtinAmap(skill) ? "高德地图" : officialDocs(skill) ? "OpenAI 官方文档" : skill.interface?.displayName || skill.name}{scopeLabel && <em className="skill-scope-badge">{scopeLabel}</em>}</strong><p>{builtinCredentials(skill) ? CREDENTIAL_DESCRIPTION : builtinProjectDocs(skill) ? PROJECT_DOCS_DESCRIPTION : builtinImage(skill) ? "通过兔子渠道生成商品图、海报和场景图片。" : builtinDocs(skill) ? "说明栖舟当前实现、配置、开发流程和能力边界。" : builtinAmap(skill) ? AMAP_DESCRIPTION : officialDocs(skill) ? "查询官方 OpenAI、Codex 和 API 文档，不代表 CS 当前实现。" : skill.interface?.shortDescription || skill.shortDescription || skill.description}</p></span></button>
            <span className="skill-management-actions">{owned && skill.scope === "user" && !skill.pluginId && <button type="button" className="skill-management-remove" title="移到 CS 的 uninstalled-skills 目录，可恢复" disabled={busy} onClick={() => void uninstall(skill)}>卸载</button>}<button type="button" className="skill-enable-switch" role="switch" aria-label={`${skill.name} 启用状态`} title={skill.enabled ? "关闭技能" : "启用技能"} aria-checked={skill.enabled} disabled={busy} onClick={() => void toggle(skill)}><span /></button></span>
          </article>;
        })}
      </section>;
    })}
    {selectedState && <SkillDetailDialog title={builtinCredentials(selectedState) ? "凭证管理" : builtinProjectDocs(selectedState) ? "项目文档管理" : builtinDocs(selectedState) ? "栖舟文档" : builtinAmap(selectedState) ? "高德地图" : selectedState.interface?.displayName || selectedState.name} description={builtinCredentials(selectedState) ? CREDENTIAL_DESCRIPTION : builtinProjectDocs(selectedState) ? PROJECT_DOCS_DESCRIPTION : builtinDocs(selectedState) ? "说明栖舟当前实现、配置、开发流程和能力边界。" : builtinAmap(selectedState) ? AMAP_DESCRIPTION : selectedState.interface?.shortDescription || selectedState.shortDescription || selectedState.description} path={selectedState.path} icon={builtinCredentials(selectedState) ? <KeyRound /> : builtinProjectDocs(selectedState) || builtinDocs(selectedState) || officialDocs(selectedState) ? <BookOpen /> : builtinAmap(selectedState) ? <MapPin /> : <Sparkles />} toolbarAction={<button type="button" className="skill-enable-switch" role="switch" aria-label={`${selectedState.name} 启用状态`} title={selectedState.enabled ? "关闭技能" : "启用技能"} aria-checked={selectedState.enabled} disabled={busy} onClick={() => void toggle(selectedState)}><span /></button>} content={content} loading={contentLoading} contentError={contentError} error={error} onOpenPath={onOpenSkillPath} onClose={() => setSelected(null)} />}
    </div>
  </div>;
}
