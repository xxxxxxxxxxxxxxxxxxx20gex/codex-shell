import { useEffect, useRef, useState } from "react";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { errorMessage } from "../../shared/errors";
import { parseSlashCommand, type SlashCommandId } from "../commands/slashCommands";
import { sendOrQueue, type AgentSession } from "../runtime/useAgentSession";
import { ThreadRevertHistoryError } from "../runtime/useThreadRevert";
import { userMessagePresentation } from "../runtime/userMessagePresentation";
import { collaborationModeForIntent, toggleComposerIntent, type ComposerIntent, type SelectableComposerIntent } from "./composerIntent";
import type { useComposerDraft } from "./useComposerDraft";

interface Props {
  session: AgentSession;
  composer: ReturnType<typeof useComposerDraft>;
  setUiError: (message: string) => void;
  setSlashMenuDismissed: (dismissed: boolean) => void;
  clearMentionResults: () => void;
  onOpenSketch?: () => void;
}

export function useComposerSubmission({ session, composer, setUiError, setSlashMenuDismissed, clearMentionResults, onOpenSketch }: Props) {
  const { draft, setDraft, mentions, setMentions, images, setImages, skills, setSkills, clearSubmitted, restoreQueued } = composer;
  const [editingMessage, setEditingMessage] = useState<{ threadId: string; turnId: string } | null>(null);
  const [commandNotice, setCommandNotice] = useState("");
  const [commandPanel, setCommandPanel] = useState<"skills" | "mcp" | "review" | null>(null);
  const [composerIntent, setComposerIntent] = useState<ComposerIntent>("default");
  const editSubmittingRef = useRef(false);
  const composerRef = useRef<HTMLDivElement>(null);
  const collaborationMode = collaborationModeForIntent(composerIntent);

  useEffect(() => setEditingMessage(null), [session.thread?.id]);

  async function selectComposerIntent(selected: SelectableComposerIntent, toggle = true) {
    if (session.running) throw new Error("当前任务完成后才能切换计划或目标模式");
    const next = toggle ? toggleComposerIntent(composerIntent, selected) : selected;
    if (next === "plan" && composerIntent !== "plan" && session.thread) {
      const activeGoal = session.threadGoal ?? await session.getThreadGoal();
      if (activeGoal) await session.clearThreadGoal();
    }
    setComposerIntent(next);
    setCommandNotice("");
    return next;
  }

  async function submitGoal(objective: string) {
    if (mentions.length > 0 || images.length > 0 || skills.length > 0) {
      throw new Error("目标模式目前只支持文字；请移除附件和 Skill 后再提交目标");
    }
    if (!session.thread) {
      const sent = await session.send(objective, [], [], "default", [], objective);
      if (!sent) throw new Error("目标消息未能发送，请重试");
    } else {
      await session.setThreadGoal(objective);
      const sent = await session.send(objective, [], [], "default");
      if (!sent) throw new Error("目标消息未能发送，请重试");
    }
    clearSubmitted();
    clearMentionResults();
    setComposerIntent("default");
    setCommandNotice("");
  }

  async function clearActiveGoal() {
    try {
      if (await session.clearThreadGoal()) {
        setCommandNotice("当前 Session 的长期目标已清除。");
      }
    } catch (error) {
      setUiError(errorMessage(error));
    }
  }

  async function runSlashCommand(id: SlashCommandId, args = "", clearDraft = true) {
    setSlashMenuDismissed(true);
    const submitsMessage = args && (id === "plan" || (id === "goal" && args.toLowerCase() !== "clear"));
    if (clearDraft && !submitsMessage) setDraft((current) => args ? "" : current.replace(/(^|\s)\/[^\s/]*$/, "$1"));
    setUiError("");
    setCommandNotice("");
    try {
      if (id === "skills") { setCommandPanel("skills"); return; }
      if (id === "mcp") { setCommandPanel("mcp"); return; }
      if (id === "绘图") { onOpenSketch?.(); return; }
      if (id === "review") {
        if (session.running) throw new Error("当前任务完成后才能启动代码审查");
        if (!args) { setCommandPanel("review"); return; }
        if (await session.startReview({ type: "custom", instructions: args })) {
          setCommandNotice("已在当前会话启动代码审查。");
        }
        return;
      }
      if (id === "plan") {
        await selectComposerIntent("plan", !args);
        if (!args) return;
        if (await session.send(args, mentions, skills, "plan", images)) {
          clearSubmitted();
          clearMentionResults();
          setCommandNotice("计划请求已发送，Codex 将先输出计划而不是直接实施。");
        }
        return;
      }
      if (id === "compact") {
        if (args) throw new Error("用法：/compact");
        if (session.running) throw new Error("当前任务完成后才能压缩这个 Session");
        await session.compactThread();
        setCommandNotice("已开始压缩当前 Session，上下文摘要会通过时间线返回。");
        return;
      }
      if (!args) {
        await selectComposerIntent("goal");
        return;
      }
      if (args.toLocaleLowerCase() === "clear") {
        if (!session.thread) throw new Error("当前没有可清除目标的 Session");
        await session.clearThreadGoal();
        setComposerIntent("default");
        setCommandNotice("当前 Session 的长期目标已清除。");
      } else {
        await selectComposerIntent("goal", false);
        await submitGoal(args);
      }
    } catch (error) {
      setUiError(errorMessage(error));
    }
  }

  async function submit() {
    const message = draft.trim();
    if (!message && mentions.length === 0 && images.length === 0) return;
    if (editingMessage) {
      if (editSubmittingRef.current) return;
      editSubmittingRef.current = true;
      try {
        await session.revertLastMessage(editingMessage.threadId, editingMessage.turnId);
        setEditingMessage(null);
        if (await session.send(message, mentions, skills, collaborationMode, images)) {
          clearSubmitted(); setCommandNotice("");
        }
      } catch (error) {
        if (error instanceof ThreadRevertHistoryError) setEditingMessage(null);
        setUiError(errorMessage(error));
      }
      finally { editSubmittingRef.current = false; }
      return;
    }
    const command = parseSlashCommand(message);
    if (command) {
      await runSlashCommand(command.id, command.args);
      return;
    }
    if (composerIntent === "goal") {
      try {
        await submitGoal(message);
      } catch (error) {
        setUiError(errorMessage(error));
      }
      return;
    }
    if (await sendOrQueue(session, message, mentions, skills, collaborationMode, images)) {
      clearSubmitted();
      clearMentionResults();
      setCommandNotice("");
    } else if (session.running) {
      setUiError("当前消息未能加入发送队列");
    }
  }

  async function steerCurrentTurn() {
    const message = draft.trim();
    if ((!message && mentions.length === 0 && images.length === 0) || !session.canSteer) return;
    setCommandNotice("正在发送引导消息…");
    if (await session.steer(message, mentions, skills, images)) {
      clearSubmitted();
      clearMentionResults();
      setCommandNotice("引导消息已发送，正在处理…");
    } else {
      setCommandNotice("");
    }
  }

  async function steerQueuedTurn(queued: (typeof session.queuedTurns)[number]) {
    if (!session.canSteer) return;
    await session.removeQueued(queued.id);
    if (!await session.steer(queued.text, queued.mentions, queued.skills, queued.images)) {
      restoreQueued(queued);
      throw new Error("引导发送失败，消息已保留在输入框，请重新发送。");
    }
  }

  async function submitWithMode(mode: "queue" | "steer") {
    if (editingMessage) { await submit(); return; }
    if (mode === "steer") {
      if (parseSlashCommand(draft.trim())) {
        setUiError("Steer 只支持普通消息，不能直接引导斜杠命令");
        return;
      }
      await steerCurrentTurn();
      return;
    }
    await submit();
  }

  async function editQueuedTurn(turn: (typeof session.queuedTurns)[number]) {
    if (draft.trim() || mentions.length || images.length || skills.length) throw new Error("请先处理当前草稿，再编辑待发送消息。");
    await session.removeQueued(turn.id);
    restoreQueued(turn);
    if (turn.addFailure) return;
    setComposerIntent(turn.collaborationMode === "plan" ? "plan" : "default");
  }

  function editLastMessage(item: Extract<ThreadItem, { type: "userMessage" }>) {
    const turn = session.turns[session.turns.length - 1];
    if (!session.thread || session.running || session.submitting || !turn || turn.status === "inProgress") return;
    if (turn.items.filter((entry) => entry.type === "userMessage").length !== 1 || !turn.items.some((entry) => entry.id === item.id)) {
      setUiError("该回合包含追加指令，暂不支持单独替换其中一条消息。");
      return;
    }
    if (draft || mentions.length || images.length || skills.length) {
      setUiError("请先发送或清空当前草稿，再编辑历史消息。");
      return;
    }
    const message = userMessagePresentation(item);
    setEditingMessage({ threadId: session.thread.id, turnId: turn.id });
    setDraft(message.text);
    setMentions(message.files);
    setImages(message.images);
    setSkills(item.content.flatMap((content) => content.type === "skill" ? [{ name: content.name, path: content.path }] : []));
    composerRef.current?.querySelector("textarea")?.focus();
  }

  return {
    commandNotice,
    setCommandNotice,
    commandPanel,
    setCommandPanel,
    composerIntent,
    setComposerIntent,
    composerRef,
    runSlashCommand,
    submitWithMode,
    steerQueuedTurn,
    editQueuedTurn,
    editLastMessage,
    editingMessage,
    clearActiveGoal,
  };
}
