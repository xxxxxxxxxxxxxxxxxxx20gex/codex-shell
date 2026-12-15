import { useEffect, useMemo, useState } from "react";
import { Check, Search, Sparkles, X } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import type { SkillMention } from "../runtime/useAgentSession";
import { builtins, localFolder, matchesSkillQuery, skillInfo } from "./skillCatalog";
import "./CommandPanels.css";

interface Props {
  codexHome: string;
  selected: SkillMention[];
  revision: number;
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  onToggle: (skill: SkillMention) => void;
  onClose: () => void;
}

export function SkillPicker({ codexHome, selected, revision, loadSkills, onToggle, onClose }: Props) {
  const [skills, setSkills] = useState<SkillMetadata[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void loadSkills(true).then((items) => { if (active) { setSkills(items); setError(""); } }).catch((value) => { if (active) setError(errorMessage(value)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadSkills, revision]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return skills.filter(skill => skill.enabled).map(skill => {
      const folder = localFolder(skill, codexHome);
      const builtin = builtins.find(item => item.id === folder);
      return { skill, builtin, ...skillInfo(skill, builtin) };
    }).filter(row => matchesSkillQuery(normalized, row.skill, row.title, row.description, row.builtin?.title ?? ""));
  }, [codexHome, query, skills]);

  return <div className="agent-command-panel skill-picker">
    <header><div><strong>Skills</strong><small>选择后会附加到下一条消息</small></div><button onClick={onClose} aria-label="关闭 Skills"><X aria-hidden="true" /></button></header>
    <div className="command-filter"><Search aria-hidden="true" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索 Skills…" /></div>
    <div className="command-panel-list">
      {loading && <p>正在读取 Skills…</p>}{error && <p className="error">{error}</p>}
      {!loading && !error && filtered.length === 0 && <p>没有可用的 Skill。</p>}
      {filtered.map(({ skill, title, description }) => {
        const active = selected.some((item) => item.path === skill.path);
        return <button key={skill.path} className={active ? "active" : ""} onClick={() => onToggle({ name: skill.name, path: skill.path })}>
          <i><Sparkles aria-hidden="true" /></i><span><strong>{title}</strong><small>{skill.pluginId ? `${skill.pluginId.split("@")[0]} · ` : ""}{description}</small></span><em>{active ? <Check aria-label="已选择" /> : "可用"}</em>
        </button>;
      })}
    </div>
  </div>;
}
