import { useEffect, useState } from "react";
import { BookOpen, KeyRound, MapPin, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";
import "./CommandPanels.css";
import "./ExtensionManagement.css";
import { SkillDetailDialog } from "./SkillDetailDialog";
import { SkillUpdateAction, type SkillUpdate } from "./SkillUpdateAction";
import { matchesSkillQuery } from "./skillSearch";

const builtins = [
  { id: "image-gen", title: "通用生图", Icon: Sparkles, command: "install_builtin_skill", group: "栖舟内置",
    description: "通过自选渠道生成或编辑图片，支持参考图和本地纯色背景抠图。", aliases: "文生图 图生图 中转站" },
  { id: "amap", title: "高德地图", Icon: MapPin, command: "install_builtin_amap", group: "栖舟内置",
    description: "查询地点、路线和天气，绘制带时间表的真实地图行程图。", aliases: "测量距离" },
  { id: "project-management-docs", title: "项目文档管理", Icon: BookOpen, command: "install_builtin_project_docs", group: "栖舟内置",
    description: "整理项目文档与交接资料，核对代码变更，修正过期说明。", aliases: "AGENTS.md 索引 文档审查" },
  { id: "local-credential-memory", title: "凭证管理", Icon: KeyRound, command: "install_builtin_credentials", group: "栖舟内置",
    description: "使用独立的明文凭证文件，按授权查找、保存和更新任务凭证。", aliases: "复用 导入 删除 API Key SSH" },
  { id: "cs-docs", title: "栖舟文档", Icon: BookOpen, command: "install_builtin_cs_docs", group: "系统",
    description: "说明栖舟当前实现、配置、开发流程和能力边界。", aliases: "CS 文档 Codex Shell 文档 实现 开发" },
] as const;

type Builtin = typeof builtins[number];

function skillInfo(skill: SkillMetadata) {
  if (skill.name === "openai-docs") {
    return { title: "OpenAI 官方文档", description: "查询官方 OpenAI、Codex 和 API 文档，不代表栖舟当前实现。", Icon: BookOpen };
  }
  return {
    title: skill.interface?.displayName || skill.name,
    description: skill.interface?.shortDescription || skill.shortDescription || skill.description,
    Icon: Sparkles,
  };
}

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
  const [updates, setUpdates] = useState<Record<string, SkillUpdate>>({});
  const [checkError, setCheckError] = useState("");
  const [updated, setUpdated] = useState("");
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
    if (!codexHome) return;
    let active = true;
    void invoke<Record<string, SkillUpdate>>("builtin_skill_updates", { codexHome }).then((result) => {
      if (!active) return;
      setUpdates(result);
      setCheckError("");
    }).catch((value) => {
      if (!active) return;
      setUpdates({});
      setCheckError(`无法检查技能更新：${errorMessage(value)}`);
    });
    return () => { active = false; };
  }, [codexHome, refresh, revision]);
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
  async function installBuiltin(command: Builtin["command"]) {
    setBusy(true); setError(""); setUpdated("");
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
  async function updateBuiltin(name: Builtin["id"], expected: SkillUpdate) {
    setBusy(true); setError(""); setUpdated("");
    try {
      await invoke("update_builtin_skill", { codexHome, name, expected });
      setUpdates((items) => ({ ...items, [name]: { state: "current" } }));
      setUpdated(name);
      onChanged?.();
    } catch (value) { setError(errorMessage(value)); }
    finally { setRefresh((value) => value + 1); setBusy(false); }
  }
  async function uninstall(skill: SkillMetadata) {
    if (skill.scope !== "user" || skill.pluginId) return;
    setBusy(true); setError(""); setUpdated("");
    try {
      await invoke<string>("uninstall_local_skill", { path: skill.path });
      onChanged?.(); setRefresh((value) => value + 1);
    }
    catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  const root = `${codexHome.split("\\").join("/").replace(/\/$/, "").toLowerCase()}/skills/`;
  function localFolder(skill: SkillMetadata) {
    if (!codexHome || skill.pluginId || skill.scope !== "user") return null;
    const path = skill.path.split("\\").join("/").toLowerCase();
    return path.startsWith(root) ? /^([^/.][^/]*)\/skill\.md$/.exec(path.slice(root.length))?.[1] : null;
  }

  const installed = new Map<string, SkillMetadata>();
  const others: SkillMetadata[] = [];
  for (const skill of skills) {
    if (skill.pluginId) continue;
    const folder = localFolder(skill);
    if (folder && builtins.some(item => item.id === folder)) installed.set(folder, skill);
    else others.push(skill);
  }
  others.sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.path.localeCompare(b.path, "en"));
  const normalized = query.trim().toLocaleLowerCase();
  const selectedState = skills.find(skill => skill.path === selected?.path) || selected;
  const detail = selectedState && (builtins.find(item => item.id === localFolder(selectedState)) ?? skillInfo(selectedState));

  function enableSwitch(skill: SkillMetadata) {
    return <button type="button" className="skill-enable-switch" role="switch" aria-label={skill.name + " 启用状态"}
      title={skill.enabled ? "关闭技能" : "启用技能"} aria-checked={skill.enabled} disabled={busy}
      onClick={() => void toggle(skill)}><span /></button>;
  }

  return <div className="workspace-page skill-management-page extension-catalog">
    <div className="workspace-page-content">
      <header className="skill-management-header">
        <h1>技能</h1>
        <div>
          <button type="button" disabled={busy} onClick={() => void install()}>从目录安装</button>
          <button type="button" onClick={onClose}>返回会话</button>
        </div>
      </header>
      <div className="skill-management-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索技能" /></div>
      {error && !selectedState && <p className="error" role="alert">{error}</p>}
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {checkError && <p className="error" role="alert">{checkError}</p>}
      {["栖舟内置", "个人", "系统"].map(group => {
        const rows = [
          ...builtins.filter(item => item.group === group).map(item => ({ ...item, skill: installed.get(item.id) })),
          ...others.filter(skill => (skill.scope === "user" ? "个人" : "系统") === group)
            .map(skill => ({ ...skillInfo(skill), id: skill.path, aliases: "", skill })),
        ].filter(row => matchesSkillQuery(normalized, row.skill, row.title, row.aliases, row.description,
          "command" in row ? row.id : ""));
        if (!rows.length) return null;
        return <section className="skill-management-section" aria-label={group} key={group}>
          <h2>{group}</h2>
          {rows.map(row => {
            const { skill, title, description, Icon } = row;
            const update = "command" in row && skill ? updates[row.id] : undefined;
            const scope = skill?.scope === "repo" ? "项目" : skill?.scope === "admin" ? "管理员" : null;
            const summary = <>
              <span className="skill-management-icon"><Icon aria-hidden="true" /></span>
              <span className="skill-management-copy">
                <span className="skill-management-title"><strong>{title}</strong>{scope && <em className="skill-scope-badge">{scope}</em>}</span>
                {update?.state === "failed" ? <span className="error" role="alert">无法检查更新：{update.error}</span>
                  : <span className="skill-management-description">{description}</span>}
              </span>
            </>;
            return <article key={row.id} className="skill-management-card">
              {skill && readSkillContent
                ? <button type="button" className="skill-management-main" onClick={() => { setError(""); setSelected(skill); }}>{summary}</button>
                : <div className="skill-management-main">{summary}</div>}
              <div className="skill-management-actions">
                {skill ? <>
                  {updated === row.id && update?.state === "current" && <span role="status" className="skill-scope-badge">已更新</span>}
                  {update && "command" in row && <SkillUpdateAction title={title} update={update}
                    busy={busy} onUpdate={() => void updateBuiltin(row.id, update)} />}
                  {localFolder(skill) && <CompactIconButton className="skill-management-remove" icon={<Trash2 aria-hidden="true" />}
                    label={"卸载" + title} title={"卸载" + title + "（可恢复）"} disabled={busy} onClick={() => void uninstall(skill)} />}
                  {enableSwitch(skill)}
                </> : "command" in row && <button type="button" className="skill-management-install" aria-label={"安装" + title}
                  disabled={busy} onClick={() => void installBuiltin(row.command)}><Plus aria-hidden="true" />安装</button>}
              </div>
            </article>;
          })}
        </section>;
      })}
      {selectedState && detail && <SkillDetailDialog title={detail.title} description={detail.description} path={selectedState.path}
        icon={<detail.Icon />} toolbarAction={enableSwitch(selectedState)} content={content} loading={contentLoading}
        contentError={contentError} error={error} onOpenPath={onOpenSkillPath} onClose={() => setSelected(null)} />}
    </div>
  </div>;
}
