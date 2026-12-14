import {
  ListCollapse,
  ListChecks,
  Plug,
  ShieldCheck,
  Pencil,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";

export type SlashCommandId = "skills" | "mcp" | "compact" | "plan" | "goal" | "review" | "绘图";

export interface SlashCommandDefinition {
  id: SlashCommandId;
  label: string;
  description: string;
  icon: LucideIcon;
  requiresThread?: boolean;
  blockedWhileRunning?: boolean;
}

const SLASH_COMMANDS: SlashCommandDefinition[] = [
  { id: "skills", label: "技能", description: "为下一条消息选择技能", icon: Sparkles },
  { id: "mcp", label: "MCP", description: "管理服务器和工具", icon: Plug },
  { id: "compact", label: "压缩上下文", description: "总结当前对话，释放上下文空间", icon: ListCollapse, requiresThread: true, blockedWhileRunning: true },
  { id: "plan", label: "计划模式", description: "先分析需求，制定执行计划", icon: ListChecks, blockedWhileRunning: true },
  { id: "goal", label: "目标", description: "设定目标，持续推进任务", icon: Target, blockedWhileRunning: true },
  { id: "review", label: "代码审查", description: "检查当前修改中的问题", icon: ShieldCheck, requiresThread: true, blockedWhileRunning: true },
  { id: "绘图", label: "绘制草图", description: "在画布上绘制并附加到消息", icon: Pencil },
];

export function activeSlashCommandQuery(text: string) {
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(text);
  return match ? match[1].toLocaleLowerCase() : null;
}

export function matchingSlashCommands(query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter((command) => command.id.includes(normalized)
    || command.label.toLocaleLowerCase().includes(normalized));
}

export function parseSlashCommand(text: string) {
  const match = /^\/(skills|mcp|compact|plan|goal|review|绘图)(?:\s+(.*))?$/i.exec(text.trim());
  if (!match) return null;
  return { id: match[1].toLocaleLowerCase() as SlashCommandId, args: match[2]?.trim() ?? "" };
}
