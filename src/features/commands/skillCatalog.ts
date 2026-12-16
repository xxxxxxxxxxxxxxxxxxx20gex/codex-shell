import { BookOpen, FileSearch, KeyRound, MapPin, Sparkles } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";

export const builtins = [
  { id: "image-gen", title: "通用生图", Icon: Sparkles, command: "install_builtin_skill", group: "栖舟内置",
    description: "通过自选渠道生成或编辑图片，支持参考图和本地纯色背景抠图。", aliases: "文生图 图生图 中转站" },
  { id: "amap", title: "高德地图", Icon: MapPin, command: "install_builtin_amap", group: "栖舟内置",
    description: "查询地点、路线和天气，绘制带时间表的真实地图行程图。", aliases: "测量距离" },
  { id: "project-management-docs", title: "项目文档管理", Icon: BookOpen, command: "install_builtin_project_docs", group: "栖舟内置",
    description: "整理项目文档与交接资料，核对代码变更，修正过期说明。", aliases: "AGENTS.md 索引 文档审查" },
  { id: "project-doc-audit", title: "项目文档质量治理规范", Icon: FileSearch, command: "install_builtin_project_doc_audit", group: "栖舟内置",
    description: "对照代码与生效状态审查项目文档，消除漂移、重复和无价值记录，保留关键约束", aliases: "文档审查 文档审核 信息漂移 去重" },
  { id: "local-credential-memory", title: "凭证管理", Icon: KeyRound, command: "install_builtin_credentials", group: "栖舟内置",
    description: "使用独立的明文凭证文件，按授权查找、保存和更新任务凭证。", aliases: "复用 导入 删除 API Key SSH" },
  { id: "cs-docs", title: "栖舟文档", Icon: BookOpen, command: "install_builtin_cs_docs", group: "系统",
    description: "说明栖舟当前实现、配置、开发流程和能力边界。", aliases: "xizhou 文档 实现 开发 CS Codex Shell" },
] as const;

export type Builtin = typeof builtins[number];

export function localFolder(skill: SkillMetadata, home: string) {
  if (!home || skill.pluginId || skill.scope !== "user") return null;
  const normalize = (value: string) => value.replace(/^\\\\\?\\/, "").replace(/\\/g, "/").toLowerCase();
  const root = `${normalize(home).replace(/\/$/, "")}/skills/`;
  const path = normalize(skill.path);
  return path.startsWith(root) ? /^([^/.][^/]*)\/skill\.md$/.exec(path.slice(root.length))?.[1] : null;
}

export function skillInfo(skill: SkillMetadata, builtin?: Builtin) {
  if (skill.name === "openai-docs" && !builtin) {
    return { title: "OpenAI 官方文档", description: "查询官方 OpenAI、Codex 和 API 文档，不代表栖舟当前实现。", Icon: BookOpen };
  }
  const title = skill.interface?.displayName || skill.name;
  let description = skill.interface?.shortDescription || skill.shortDescription || skill.description;
  if (builtin?.id === "local-credential-memory" && !description.includes("明文")) {
    description = `使用独立的明文凭证文件。${description}`;
  }
  return { title, description, Icon: builtin?.Icon ?? Sparkles };
}

export function matchesSkillQuery(query: string, skill: SkillMetadata | undefined, ...catalogLabels: string[]) {
  return !query || [...catalogLabels, skill?.name, skill?.interface?.displayName,
    skill?.interface?.shortDescription, skill?.shortDescription, skill?.description]
    .join(" ").toLocaleLowerCase().includes(query);
}
