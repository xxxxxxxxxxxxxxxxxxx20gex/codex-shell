import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import {
  DEFAULT_APPROVAL_REVIEWER,
  DEFAULT_PERMISSION_MODE,
  getApprovalsReviewer,
  getPermissionMode,
  getTurnSandboxPolicy,
  type ApprovalReviewerMode,
  type PermissionMode,
} from "../approvals/permissionModes";
import { commandDisabled } from "../commands/SlashCommandMenu";
import {
  activeSlashCommandQuery,
  matchingSlashCommands,
  parseSlashCommand,
  type SlashCommandId,
} from "../commands/slashCommands";
import { composerSubmitAction } from "../composer/SendModeControl";
import {
  collaborationModeForIntent,
  toggleComposerIntent,
  type ComposerIntent,
  type SelectableComposerIntent,
} from "../composer/composerIntent";
import { useComposerDropPaths } from "../composer/useComposerDropPaths";
import { useResizablePanels } from "../layout/useResizablePanels";
import { activeChannel, activeConversation, replaceChannel } from "../models/channels";
import { useProviderSettingsSave } from "../models/useProviderSettingsSave";
import type { ModelSettings, PersonalizationSettings, ProviderSettings } from "../models/types";
import type { PreferencesSection } from "../preferences/PreferencesPanel";
import {
  sendOrQueue,
  type FileMention,
  type ImageAttachment,
  type SkillMention,
  useAgentSession,
} from "../runtime/useAgentSession";
import { ThreadRevertHistoryError } from "../runtime/useThreadRevert";
import {
  activeFileMentionQuery,
  type DefaultProjectDirectory,
  replaceActiveFileMention,
  resolveFileSearchPath,
} from "../workspaces/workspaceState";
import { errorMessage } from "../../shared/errors";
import { useSidebarProjects } from "../threads/useSidebarProjects";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { userMessagePresentation } from "../runtime/userMessagePresentation";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import {
  approvalReviewerFromThread,
  permissionModeFromThread,
  providerSettingsFromThread,
} from "../runtime/authoritativeThreadSettings";

const initialProviderSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: null,
  channels: [],
};

const initialPersonalization: PersonalizationSettings = {
  customInstructions: "",
  theme: "light",
};

export function useAppController(options: { onOpenSketch?: () => void } = {}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [preferencesSection, setPreferencesSection] = useState<PreferencesSection>("personalization");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [settings, setSettings] = useState(initialProviderSettings);
  const [settingsReady, setSettingsReady] = useState(false);
  const [personalization, setPersonalization] = useState(initialPersonalization);
  const [modelDisplayName, setModelDisplayName] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editingMessage, setEditingMessage] = useState<{ threadId: string; turnId: string } | null>(null);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(DEFAULT_PERMISSION_MODE);
  const [approvalReviewer, setApprovalReviewer] = useState<ApprovalReviewerMode>(DEFAULT_APPROVAL_REVIEWER);
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null);
  const [defaultProjectDirectory, setDefaultProjectDirectory] = useState<DefaultProjectDirectory | null>(null);
  const [workspaceExplorerInitialPath, setWorkspaceExplorerInitialPath] = useState<string | null>(null);
  const [mentions, setMentions] = useState<FileMention[]>([]);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [skills, setSkills] = useState<SkillMention[]>([]);
  const [mentionResults, setMentionResults] = useState<FuzzyFileSearchResult[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [uiError, setUiError] = useState("");
  const [commandNotice, setCommandNotice] = useState("");
  const [commandPanel, setCommandPanel] = useState<"skills" | "mcp" | "review" | null>(null);
  const [composerIntent, setComposerIntent] = useState<ComposerIntent>("default");
  const [slashMenuDismissed, setSlashMenuDismissed] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const mentionRequestRef = useRef(0);
  const editSubmittingRef = useRef(false);
  const composerRef = useRef<HTMLDivElement>(null);
  const panels = useResizablePanels();
  const newThreadCwd = pendingProjectPath ?? defaultProjectDirectory?.path ?? null;
  const conversation = activeConversation(settings);
  const session = useAgentSession(conversation, permissionMode, approvalReviewer, newThreadCwd, personalization, settingsReady);
  const sidebarProjects = useSidebarProjects(session.codexHome ?? "");
  const listAvailableSkills = session.listSkills;
  useEffect(() => {
    if (!session.skillsRevision) return;
    let active = true;
    void listAvailableSkills(true).then((items) => {
      if (active) setSkills((selected) => selected.filter((skill) => items.some((item) => item.path === skill.path && item.enabled)));
    }).catch((error) => { if (active) setUiError(errorMessage(error)); });
    return () => { active = false; };
  }, [session.skillsRevision, listAvailableSkills]);
  const searchFiles = session.searchFiles;
  const currentProjectPath = session.thread?.cwd ? String(session.thread.cwd) : newThreadCwd;
  const mentionQuery = activeFileMentionQuery(draft);
  const typedSlashQuery = activeSlashCommandQuery(draft);
  const slashQuery = slashMenuDismissed ? null : typedSlashQuery;
  const collaborationMode = collaborationModeForIntent(composerIntent);
  const slashCommands = slashQuery === null ? [] : matchingSlashCommands(slashQuery);
  const slashMenuVisible = commandPanel === null && slashQuery !== null;
  const authoritativeThreadSettings = session.threadSettings;
  const activeThreadId = session.thread?.id ?? null;
  const readAuthoritativeGoal = session.getThreadGoal;
  const providerSave = useProviderSettingsSave(settings, setSettings, session, settingsReady, async (next) => {
    if (!session.thread) return;
    const model = activeConversation(next);
    await session.updateThreadSettings({
      model: model.modelId || null, effort: model.reasoningEffort, summary: model.reasoningSummary,
      serviceTier: model.serviceTier === "default" ? null : model.serviceTier,
      approvalPolicy: getPermissionMode(permissionMode).approvalPolicy,
      approvalsReviewer: getApprovalsReviewer(permissionMode, approvalReviewer),
      sandboxPolicy: getTurnSandboxPolicy(permissionMode),
    });
  });
  async function changeModelSettings(next: ModelSettings) {
    try { await saveModelSettings(next); }
    catch (error) { setUiError(errorMessage(error)); }
  }

  async function saveModelSettings(next: ModelSettings, requiresRestart = false) {
    const channel = activeChannel(settings);
    if (!channel) return;
    const nextSettings = replaceChannel(settings, { ...channel, conversation: next });
    await providerSave.save(nextSettings, requiresRestart);
    setModelDisplayName(null);
  }

  const saveProviderSettings = providerSave.save;
  async function saveAdvancedModelSettings({ conversation: next, channelId, requiresRestart }: { conversation: ModelSettings; channelId: string; requiresRestart: boolean }) {
    const target = settings.channels.find((channel) => channel.id === channelId);
    if (!target) throw new Error("所选渠道不存在，请重新打开设置");
    await saveProviderSettings({ ...replaceChannel(settings, { ...target, conversation: next }), activeChannelId: channelId }, requiresRestart);
    setModelDisplayName(null);
    setSettingsOpen(false);
  }
  const persistedSettings = providerSave.persisted;

  async function savePersonalization(next: PersonalizationSettings) {
    if ("__TAURI_INTERNALS__" in window) {
      await invoke("save_personalization_settings", { settings: next });
    }
    setPersonalization(next);
  }

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) {
      setSettingsReady(true);
      return;
    }
    let active = true;
    const loadSettings = invoke<ProviderSettings>("load_model_settings")
      .then((loaded) => {
        if (!active) return;
        const normalized = { ...loaded, channels: loaded.channels.map((channel) => ({ ...channel, conversation: { ...channel.conversation, modelId: channel.conversation.modelId ?? "" } })) };
        persistedSettings.current = normalized;
        setSettings(normalized);
      })
      .catch((error) => { if (active) setUiError(`模型配置读取失败：${errorMessage(error)}`); });
    const loadPersonalization = invoke<PersonalizationSettings>("load_personalization_settings")
      .then((loaded) => { if (active) setPersonalization(loaded); })
      .catch(() => undefined);
    const loadProjectDirectory = invoke<DefaultProjectDirectory>("get_default_project_directory")
      .then((directory) => { if (active) setDefaultProjectDirectory(directory); })
      .catch((error) => { if (active) setUiError(errorMessage(error)); });
    void Promise.allSettled([loadSettings, loadPersonalization, loadProjectDirectory]).then(() => {
      if (active && persistedSettings.current) setSettingsReady(true);
    });
    return () => { active = false; };
  }, [persistedSettings]);

  useEffect(() => {
    if (!authoritativeThreadSettings || providerSave.saving.current) return;
    setSettings((current) => providerSettingsFromThread(current, authoritativeThreadSettings));
    setPermissionMode(permissionModeFromThread(authoritativeThreadSettings));
    setApprovalReviewer(approvalReviewerFromThread(authoritativeThreadSettings));
    setModelDisplayName(null);
  }, [authoritativeThreadSettings, providerSave.saving]);

  useEffect(() => {
    setUiError("");
    setSkills([]);
    setEditingMessage(null);
  }, [activeThreadId]);

  useEffect(() => {
    if (!activeThreadId) return;
    void readAuthoritativeGoal().catch((error) => setUiError(errorMessage(error)));
  }, [activeThreadId, readAuthoritativeGoal]);

  useEffect(() => {
    const requestId = ++mentionRequestRef.current;
    if (!currentProjectPath || mentionQuery === null) {
      setMentionResults([]);
      setMentionLoading(false);
      return;
    }
    setMentionLoading(true);
    const timeout = window.setTimeout(() => {
      void searchFiles(mentionQuery).then((results) => {
        if (mentionRequestRef.current === requestId) setMentionResults(results);
      }).catch((error) => {
        if (mentionRequestRef.current === requestId) setUiError(errorMessage(error));
      }).finally(() => {
        if (mentionRequestRef.current === requestId) setMentionLoading(false);
      });
    }, 120);
    return () => window.clearTimeout(timeout);
  }, [currentProjectPath, mentionQuery, searchFiles]);

  useEffect(() => setSlashSelectedIndex(0), [slashQuery]);

  useDismissiblePopover<HTMLDivElement>({
    open: slashMenuVisible || commandPanel !== null,
    onClose: () => {
      setSlashMenuDismissed(true);
      setCommandPanel(null);
    },
    isInside: (target) => target instanceof Element && Boolean(target.closest(".slash-command-menu, .agent-command-panel, .composer-add-menu")),
  });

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
    setDraft("");
    setSkills([]);
    setMentionResults([]);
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
    if (clearDraft) setDraft((current) => args ? "" : current.replace(/(^|\s)\/[^\s/]*$/, "$1"));
    setUiError("");
    setCommandNotice("");
    try {
      if (id === "skills") { setCommandPanel("skills"); return; }
      if (id === "mcp") { setCommandPanel("mcp"); return; }
      if (id === "绘图") { options.onOpenSketch?.(); return; }
      if (id === "review") {
        if (session.running) throw new Error("当前任务完成后才能启动代码审查");
        if (!args) { setCommandPanel("review"); return; }
        if (await session.startReview({ type: "custom", instructions: args }, "inline")) {
          setCommandNotice("原生代码审查已在当前 Session 启动。");
        }
        return;
      }
      if (id === "plan") {
        await selectComposerIntent("plan", !args);
        if (!args) return;
        if (await session.send(args, mentions, skills, "plan", images)) {
          setMentions([]);
          setSkills([]);
          setImages([]);
          setMentionResults([]);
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
          setDraft(""); setMentions([]); setImages([]); setSkills([]); setCommandNotice("");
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
      setDraft("");
      setMentions([]);
      setSkills([]);
      setImages([]);
      setMentionResults([]);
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
      setDraft("");
      setMentions([]);
      setSkills([]);
      setImages([]);
      setMentionResults([]);
      setCommandNotice("引导消息已发送，正在处理…");
    } else {
      setCommandNotice("");
    }
  }

  async function steerQueuedTurn(queued: (typeof session.queuedTurns)[number]) {
    if (!session.canSteer) return;
    await session.removeQueued(queued.id);
    if (!await session.steer(queued.text, queued.mentions, queued.skills, queued.images)) {
      setDraft((current) => current ? `${current}\n\n${queued.text}` : queued.text);
      setMentions((current) => [...current, ...queued.mentions]);
      setImages((current) => [...current, ...(queued.images ?? [])]);
      setSkills((current) => [...current, ...queued.skills]);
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

  function startNewTask() {
    setDraft("");
    setMentions([]);
    setSkills([]);
    setImages([]);
    setCommandPanel(null);
    setSlashMenuDismissed(false);
    setCommandNotice("");
    setComposerIntent("default");
    setPendingProjectPath(null);
    session.startNewTask();
  }

  function changePermissionMode(next: PermissionMode) {
    if (next === permissionMode) return;
    setPermissionMode(next);
    setCommandNotice("权限设置将在当前 Session 的下一条消息生效。");
    if (session.thread) {
      const mode = getPermissionMode(next);
      void session.updateThreadSettings({
        approvalPolicy: mode.approvalPolicy,
        approvalsReviewer: getApprovalsReviewer(next, approvalReviewer),
        sandboxPolicy: getTurnSandboxPolicy(next),
      }).catch((error) => setUiError(`权限设置未能同步到 app-server：${errorMessage(error)}`));
    }
  }

  function changeApprovalReviewer(next: ApprovalReviewerMode) {
    if (next === approvalReviewer) return;
    setApprovalReviewer(next);
    setCommandNotice(next === "auto_review"
      ? "自动风险审查将在下一条消息生效。"
      : "受保护操作将在下一条消息起由你审批。");
    if (session.thread) {
      void session.updateThreadSettings({ approvalsReviewer: getApprovalsReviewer(permissionMode, next) })
        .catch((error) => setUiError(`审批策略未能同步到 app-server：${errorMessage(error)}`));
    }
  }

  function changeProject(path: string | null) {
    if (session.thread) return;
    if (path) {
      if (!session.codexHome) { setUiError("运行环境尚未准备好，请连接后再选择项目。"); return; }
      if (!sidebarProjects.enroll(path)) return;
    }
    setWorkspaceExplorerInitialPath(null);
    setMentions([]);
    setMentionResults([]);
    setPendingProjectPath(path);
  }

  function openWorkspaceExplorer(initialFilePath: string | null = null) {
    setWorkspaceExplorerInitialPath(initialFilePath);
  }

  function selectMention(result: FuzzyFileSearchResult) {
    if (result.match_type === "directory") {
      const directoryQuery = result.path.replace(/\\/g, "/").replace(/\/$/, "");
      setDraft((current) => current.replace(/(^|\s)@[^\s@]*$/, `$1@${directoryQuery}/`));
      return;
    }
    const mention = { name: result.file_name, path: resolveFileSearchPath(result) };
    setMentions((current) => current.some((item) => item.path === mention.path) ? current : [...current, mention]);
    setDraft((current) => replaceActiveFileMention(current, result.file_name));
    setMentionResults([]);
  }

  function addImages(paths: string[]) {
    setImages((current) => [...current, ...paths.filter((path) => !current.some((item) => item.path === path)).map((path) => ({ name: path.split(/[\\/]/).pop() || path, path }))]);
    setUiError("");
  }

  async function handleComposerPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const item = Array.from(event.clipboardData.items).find((entry) => entry.type.startsWith("image/"));
    const file = item?.getAsFile();
    if (!file) return;
    event.preventDefault();
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("无法读取剪贴板图片"));
        reader.onerror = () => reject(reader.error ?? new Error("无法读取剪贴板图片"));
        reader.readAsDataURL(file);
      });
      if (!("__TAURI_INTERNALS__" in window)) {
        setImages((current) => [...current, { name: `粘贴图片 ${current.length + 1}`, url }]);
      } else {
        const path = await invoke<string>("save_pasted_image", { dataUrl: url });
        setImages((current) => [...current, { name: path.split(/[\\/]/).pop() ?? "粘贴图片", path }]);
      }
      setUiError("");
    } catch (error) {
      setUiError(errorMessage(error));
    }
  }

  function addFiles(paths: string[]) {
    setMentions((current) => [...current, ...paths.filter((path) => !current.some((item) => item.path === path)).map((path) => ({ name: path.split(/[\\/]/).pop() || path, path }))]);
    setUiError("");
  }

  function addDroppedPaths(paths: string[]) {
    const imagePaths = paths.filter((path) => /\.(avif|png|jpe?g|gif|webp|bmp)$/i.test(path));
    const filePaths = paths.filter((path) => !imagePaths.includes(path));
    addImages(imagePaths);
    addFiles(filePaths);
  }

  useComposerDropPaths(composerRef, addDroppedPaths, setUiError);

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (slashMenuVisible && slashCommands.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        setSlashSelectedIndex((current) => (current + direction + slashCommands.length) % slashCommands.length);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setSlashMenuDismissed(true);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        const command = slashCommands[slashSelectedIndex] ?? slashCommands[0];
        if (command && commandDisabled(command, Boolean(session.thread), session.running)) {
          setUiError(command.requiresThread && !session.thread ? "请先发送一条消息创建 Session" : "当前任务运行期间不能执行该命令");
        } else if (command) {
          void runSlashCommand(command.id);
        }
        return;
      }
    }
    const action = composerSubmitAction(event, session.canSteer);
    if (!action) return;
    event.preventDefault();
    if (action === "steerUnavailable") {
      setUiError("当前阶段不可引导");
      return;
    }
    if (action === "steer") {
      void submitWithMode("steer");
      return;
    }
    void submitWithMode("queue");
  }

  function toggleSkill(skill: SkillMention) {
    setSkills((current) => current.some((item) => item.path === skill.path)
      ? current.filter((item) => item.path !== skill.path)
      : [...current, skill]);
  }

  async function setSkillEnabled(path: string, enabled: boolean) {
    const effectiveEnabled = await session.setSkillEnabled(path, enabled);
    if (!effectiveEnabled) setSkills((selected) => selected.filter((item) => item.path !== path));
    return effectiveEnabled;
  }

  function openPreferences(section: PreferencesSection = "personalization") {
    setPreferencesSection(section);
    setPreferencesOpen(true);
  }

  async function editQueuedTurn(turn: (typeof session.queuedTurns)[number]) {
    if (draft.trim() || mentions.length || images.length || skills.length) throw new Error("请先处理当前草稿，再编辑待发送消息。");
    await session.removeQueued(turn.id);
    setDraft(turn.text); setMentions(turn.mentions); setImages(turn.images ?? []); setSkills(turn.skills);
    const channel = activeChannel(settings);
    if (channel) {
      const restored = replaceChannel(settings, { ...channel, conversation: turn.settings });
      void saveProviderSettings(restored).catch((error) => setUiError(errorMessage(error)));
    }
    setPermissionMode(turn.permissionMode); setApprovalReviewer(turn.approvalReviewer);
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
    ...panels,
    session,
    settingsOpen,
    setSettingsOpen,
    preferencesOpen,
    setPreferencesOpen,
    preferencesSection,
    openPreferences,
    modelPickerOpen,
    setModelPickerOpen,
    settings,
    conversation,
    setSettings,
    saveAdvancedModelSettings,
    saveProviderSettings,
    personalization,
    savePersonalization,
    modelDisplayName,
    setModelDisplayName,
    changeModelSettings,
    draft,
    setDraft,
    permissionMode,
    approvalReviewer,
    pendingProjectPath,
    sidebarProjects,
    defaultProjectRoot: defaultProjectDirectory?.rootPath,
    workspaceExplorerInitialPath,
    mentions,
    setMentions,
    images,
    setImages,
    skills,
    mentionResults,
    mentionLoading,
    uiError,
    setUiError,
    commandNotice,
    setCommandNotice,
    commandPanel,
    setCommandPanel,
    composerIntent,
    setComposerIntent,
    setSlashMenuDismissed,
    slashSelectedIndex,
    composerRef,
    currentProjectPath,
    mentionQuery,
    slashQuery,
    slashMenuVisible,
    runSlashCommand,
    submitWithMode,
    steerQueuedTurn,
    editQueuedTurn,
    editLastMessage,
    editingMessage,
    startNewTask,
    changePermissionMode,
    changeApprovalReviewer,
    changeProject,
    openWorkspaceExplorer,
    selectMention,
    addDroppedPaths,
    handleComposerPaste,
    handleComposerKeyDown,
    toggleSkill,
    setSkillEnabled,
    clearActiveGoal,
  };
}
