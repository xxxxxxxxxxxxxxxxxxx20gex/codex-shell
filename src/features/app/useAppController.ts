import { useCallback, useEffect, useEffectEvent, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import {
  DEFAULT_APPROVAL_REVIEWER,
  DEFAULT_PERMISSION_MODE,
  permissionParams,
  type ApprovalReviewerMode,
  type PermissionMode,
} from "../approvals/permissionModes";
import { commandDisabled } from "../commands/SlashCommandMenu";
import { activeSlashCommandQuery, matchingSlashCommands } from "../commands/slashCommands";
import { composerSubmitAction } from "../composer/SendModeControl";
import { useComposerSubmission } from "../composer/useComposerSubmission";
import { useDropPaths } from "../../shared/useDropPaths";
import { useComposerDraft } from "../composer/useComposerDraft";
import { useResizablePanels } from "../layout/useResizablePanels";
import { activeChannel, activeConversation, appendOpenAiBuiltinModels, replaceChannel } from "../models/channels";
import { gatewayModels } from "../models/gatewayModels";
import { useProviderSettingsSave } from "../models/useProviderSettingsSave";
import type { ModelSettings, PersonalizationSettings, ProviderSettings } from "../models/types";
import type { PreferencesSection } from "../preferences/PreferencesPanel";
import { type SkillMention, useAgentSession } from "../runtime/useAgentSession";
import {
  activeFileMentionQuery,
  type DefaultProjectDirectory,
  replaceActiveFileMention,
  resolveFileSearchPath,
} from "../workspaces/workspaceState";
import { errorMessage } from "../../shared/errors";
import { useSidebarProjects } from "../threads/useSidebarProjects";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { reportActivity } from "../../plugins/workspaceActivity";
import {
  permissionModeFromThread,
  providerSettingsFromThread,
} from "../runtime/authoritativeThreadSettings";

const initialProviderSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: null,
  channels: [],
};

const initialPersonalization: PersonalizationSettings = {
  smartTitles: true,
  uiAnimations: true,
  customInstructions: "",
  theme: "light",
  contentWidth: "standard",
};

export function useAppController(options: { onOpenSketch?: () => void } = {}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [preferencesSection, setPreferencesSection] = useState<PreferencesSection>("personalization");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [settings, setSettings] = useState(initialProviderSettings);
  const [settingsReady, setSettingsReady] = useState(false);
  const [personalization, setPersonalization] = useState(initialPersonalization);
  const [preferenceState, setPreferenceState] = useState<"loading" | "ready" | "saving" | "failed">("loading");
  const [modelDisplayName, setModelDisplayName] = useState<string | null>(null);
  const composer = useComposerDraft();
  const { draft, setDraft, mentions, setMentions, images, setImages, skills, setSkills } = composer;
  const [draftMode, setDraftMode] = useState<PermissionMode>(DEFAULT_PERMISSION_MODE);
  const [draftReviewer, setDraftReviewer] = useState<ApprovalReviewerMode>(DEFAULT_APPROVAL_REVIEWER);
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null);
  const [defaultProjectDirectory, setDefaultProjectDirectory] = useState<DefaultProjectDirectory | null>(null);
  const directoryRequest = useRef<symbol | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [workspaceExplorerInitialPath, setWorkspaceExplorerInitialPath] = useState<string | null>(null);
  const [mentionResults, setMentionResults] = useState<FuzzyFileSearchResult[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [uiError, setUiError] = useState("");
  const [slashMenuDismissed, setSlashMenuDismissed] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const mentionRequestRef = useRef(0);
  const panels = useResizablePanels();
  const newThreadCwd = pendingProjectPath ?? (loadingDirectory ? null : defaultProjectDirectory?.path ?? null);
  const conversation = activeConversation(settings);
  const session = useAgentSession(conversation, draftMode, draftReviewer, newThreadCwd, personalization, settingsReady);
  const listModels = session.listModels;
  const provider = activeChannel(settings);
  const modelVendor = provider?.vendor;
  const modelCatalog = provider?.catalog;
  const loadModels = useCallback(async () => {
    const models = await listModels();
    if (modelCatalog?.kind === "gateway") return gatewayModels(modelCatalog.models, models);
    return modelVendor === "openai" ? appendOpenAiBuiltinModels(models) : models;
  }, [listModels, modelVendor, modelCatalog]);
  const submission = useComposerSubmission({
    session, composer, setUiError, setSlashMenuDismissed,
    clearMentionResults: () => setMentionResults([]), onOpenSketch: options.onOpenSketch,
  });
  const { commandPanel, setCommandPanel, setCommandNotice, setComposerIntent, composerRef, runSlashCommand, submitWithMode } = submission;
  const sidebarProjects = useSidebarProjects(session.codexHome ?? "");
  const listAvailableSkills = session.listSkills;
  const hasSelectedSkills = useEffectEvent(() => skills.length > 0);
  useEffect(() => {
    if (!session.codexHome || !hasSelectedSkills()) return;
    let active = true;
    void listAvailableSkills(true).then((items) => {
      if (active) setSkills((selected) => selected.filter((skill) => items.some((item) => item.path === skill.path && item.enabled)));
    }).catch((error) => { if (active) setUiError(errorMessage(error)); });
    return () => { active = false; };
  }, [session.skillsRevision, session.codexHome, listAvailableSkills, setSkills]);
  const searchFiles = session.searchFiles;
  const currentProjectPath = session.thread?.cwd ? String(session.thread.cwd) : newThreadCwd;
  const mentionQuery = activeFileMentionQuery(draft);
  const typedSlashQuery = activeSlashCommandQuery(draft);
  const slashQuery = slashMenuDismissed ? null : typedSlashQuery;
  const slashCommands = slashQuery === null ? [] : matchingSlashCommands(slashQuery);
  const slashMenuVisible = commandPanel === null && slashQuery !== null;
  const authoritativeThreadSettings = session.threadSettings;
  const permissionMode = authoritativeThreadSettings ? permissionModeFromThread(authoritativeThreadSettings) : draftMode;
  const approvalReviewer = authoritativeThreadSettings?.approvalsReviewer ?? draftReviewer;
  const activeThreadId = session.thread?.id ?? null;
  const readAuthoritativeGoal = session.getThreadGoal;
  const providerSave = useProviderSettingsSave(settings, setSettings, session, settingsReady, async (next) => {
    if (!session.thread) return;
    const model = activeConversation(next);
    await session.updateThreadSettings({
      model: model.modelId || null, effort: model.reasoningEffort, summary: model.reasoningSummary,
      serviceTier: model.serviceTier === "default" ? null : model.serviceTier,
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

  async function savePersonalization(change: Partial<PersonalizationSettings>) {
    if (preferenceState === "failed") throw new Error("偏好读取失败，请重新启动后再试。");
    if (preferenceState !== "ready") throw new Error("正在读写偏好，请稍后重试。");
    const next = { ...personalization, ...change };
    setPreferenceState("saving");
    try {
      if ("__TAURI_INTERNALS__" in window) {
        await invoke("save_personalization_settings", { settings: next });
      }
      setPersonalization(next);
    } finally {
      setPreferenceState("ready");
    }
  }

  const loadProjectDirectory = useCallback(async () => {
    const request = Symbol();
    directoryRequest.current = request;
    setLoadingDirectory(true);
    try {
      const directory = await invoke<DefaultProjectDirectory>("get_default_project_directory");
      if (request === directoryRequest.current) setDefaultProjectDirectory(directory);
    } catch (error) {
      if (request !== directoryRequest.current) return;
      setDefaultProjectDirectory(null);
      setUiError(errorMessage(error));
    } finally {
      if (request === directoryRequest.current) setLoadingDirectory(false);
    }
  }, []);

  function applyWorkspace(directory: DefaultProjectDirectory) {
    directoryRequest.current = null;
    setLoadingDirectory(false);
    setDefaultProjectDirectory(directory);
    if (!session.thread && !pendingProjectPath) setWorkspaceExplorerInitialPath(null);
  }

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) {
      setSettingsReady(true);
      setPreferenceState("ready");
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
      .then((loaded) => {
        if (!active) return;
        setPersonalization(loaded);
        setPreferenceState("ready");
      })
      .catch((error) => {
        if (!active) return;
        setPreferenceState("failed");
        setUiError(errorMessage(error));
      });
    void Promise.allSettled([loadSettings, loadPersonalization, loadProjectDirectory()]).then(() => {
      if (active && persistedSettings.current) setSettingsReady(true);
    });
    return () => { active = false; directoryRequest.current = null; };
  }, [persistedSettings, loadProjectDirectory]);

  useEffect(() => {
    if (!authoritativeThreadSettings || !("model" in authoritativeThreadSettings) || providerSave.saving.current) return;
    setSettings((current) => providerSettingsFromThread(current, authoritativeThreadSettings));
    setModelDisplayName(null);
  }, [authoritativeThreadSettings, providerSave.saving]);

  useEffect(() => {
    setUiError("");
    setSkills([]);
  }, [activeThreadId, setSkills]);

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
    setWorkspaceExplorerInitialPath(null);
    if ("__TAURI_INTERNALS__" in window) void loadProjectDirectory();
    session.startNewTask();
    reportActivity("newConversation");
  }

  function changePermissionMode(next: PermissionMode) {
    if (next === permissionMode) return;
    if (!session.thread) return setDraftMode(next);
    void session.changePermissions(permissionParams(next, approvalReviewer));
  }

  function changeApprovalReviewer(next: ApprovalReviewerMode) {
    if (next === approvalReviewer) return;
    if (!session.thread) return setDraftReviewer(next);
    void session.changePermissions({ approvalsReviewer: next });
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

  useDropPaths(composerRef, addDroppedPaths, setUiError);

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
    providerSyncFailure: providerSave.syncFailure,
    loadModels,
    personalization,
    preferenceState,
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
    defaultProjectDirectory,
    applyWorkspace,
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
    ...submission,
    setSlashMenuDismissed,
    slashSelectedIndex,
    currentProjectPath,
    mentionQuery,
    slashQuery,
    slashMenuVisible,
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
  };
}
