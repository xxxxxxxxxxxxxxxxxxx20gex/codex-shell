import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  MessageSquarePlus,
  MessageCircle,
  PanelLeft,
  PanelRight,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { PermissionModeSelector } from "./features/approvals/PermissionModeSelector";
import { AttachmentGallery, AttachmentPreviewDialog } from "./features/attachments/AttachmentGallery";
import { ImageAnnotationContext } from "./features/attachments/ImageAnnotationContext";
import { McpStatusPanel } from "./features/commands/McpStatusPanel";
import { ReviewPanel } from "./features/commands/ReviewPanel";
import { SkillPicker } from "./features/commands/SkillPicker";
import { SkillManagementPage } from "./features/commands/SkillManagementPage";
import { SendModeControl } from "./features/composer/SendModeControl";
import { ComposerAddMenu } from "./features/composer/ComposerAddMenu";
import { ComposerIntentControl } from "./features/composer/ComposerIntentControl";
import { ComposerGoalStatus } from "./features/composer/ComposerGoalStatus";
import { SlashCommandMenu } from "./features/commands/SlashCommandMenu";
import { activeChannel } from "./features/models/channels";
import { modelIdDisplayName } from "./features/models/modelPresentation";
import { ModelQuickPicker } from "./features/models/ModelQuickPicker";
import { ModelSettingsPanel } from "./features/models/ModelSettingsPanel";
import { PreferencesPanel } from "./features/preferences/PreferencesPanel";
import { ContentWidthMenu } from "./features/layout/ContentWidthMenu";
import { useUpdateNotice } from "./features/preferences/useUpdateNotice";
import { RuntimeNoticeBanner } from "./features/runtime/RuntimeNoticeBanner";
import { useAppController } from "./features/app/useAppController";
import { ServerInteractionDialog } from "./features/interactions/ServerInteractionDialog";
import { ConversationTimeline } from "./features/threads/ConversationTimeline";
import { ContextUsageControl } from "./features/threads/ContextUsageControl";
import { ThreadHistoryList } from "./features/threads/ThreadHistoryList";
import { threadTitle, threadFullTitle } from "./features/threads/threadPresentation";
import { FileMentionMenu } from "./features/workspaces/FileMentionMenu";
import { WorkspaceExplorer } from "./features/workspaces/WorkspaceExplorer";
import { SideChatPanel } from "./features/runtime/SideChatPanel";
import { WorkspaceSelector } from "./features/workspaces/WorkspaceSelector";
import { WindowTitleBar } from "./features/window/WindowTitleBar";
import { ContextMenuPolicy } from "./features/window/ContextMenuPolicy";
import { EmptyWorkspace } from "./features/layout/EmptyWorkspace";
import { pluginPages, type PluginId } from "./plugins/registry";
import { PluginSlot } from "./plugins/host";
import { AgentPluginPage } from "./plugins/AgentPluginPage";
import { useComposerActivity } from "./plugins/workspaceActivity";
import { CompactIconButton } from "./shared/CompactIconButton";
import { TransientNotice } from "./shared/TransientNotice";
import { QueuedMessageList } from "./features/composer/QueuedMessageList";
import { ComposerResizeHandle } from "./features/composer/ComposerResizeHandle";
import { errorMessage } from "./shared/errors";
import { isPathWithinRoot, resolveLinkedProjectPath } from "./features/workspaces/workspaceState";
import { defaultInspectorWidth, PANEL_LIMITS, type InspectorView } from "./features/layout/panelLayout";

function App() {
  const updateNotice = useUpdateNotice();
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [sketchOpen, setSketchOpen] = useState(false);
  const [inspectorView, setInspectorView] = useState<InspectorView>("home");
  const [mainView, setMainView] = useState<"conversation" | "skills" | PluginId>("conversation");
  const page = pluginPages.find(plugin => plugin.id === mainView);
  const [sideChatMaximized, setSideChatMaximized] = useState(false);
  const {
    workspaceGridRef,
    workspaceGridStyle,
    sidebarOpen,
    setSidebarOpen,
    inspectorOpen,
    setInspectorOpen,
    sidebarWidth,
    inspectorWidth,
    setInspectorWidth,
    resizingPanel,
    beginPanelResize,
    resizePanelByKey,
    resizePanel,
    finishPanelResize,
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
    saveAdvancedModelSettings,
    saveProviderSettings,
    providerSyncFailure,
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
  } = useAppController({ onOpenSketch: () => setSketchOpen(true) });
  const typing = useComposerActivity(session.thread?.id, mainView === "conversation" && !!draft);

  useLayoutEffect(() => {
    // Body portals (context menus and previews) must inherit the selected theme too.
    const previous = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = personalization.theme;
    return () => {
      if (previous === undefined) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = previous;
    };
  }, [personalization.theme]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-animations-off", !personalization.uiAnimations);
    return () => root.removeAttribute("data-animations-off");
  }, [personalization.uiAnimations]);
  const openSideChat = session.sideChat.openChat;

  useLayoutEffect(() => {
    const input = composerInputRef.current;
    if (!input) return;
    if (draft && input.dataset.manualHeight) return;
    delete input.dataset.manualHeight;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 320)}px`;
  }, [draft]);

  useEffect(() => {
    setInspectorWidth(defaultInspectorWidth(inspectorView));
  }, [inspectorView, setInspectorWidth]);

  function toggleInspectorMaximized(view?: "chat" | "files") {
    setInspectorOpen(true);
    if (view === "files") {
      // Keep the Explorer mounted when the maximize click races with a
      // drawer close/navigation update. Maximizing is a layout operation,
      // not a request to change the active feature.
      setInspectorView("files");
    }
    setSideChatMaximized((value) => !value);
  }

  const inspectorParentId = useRef(session.thread?.id);
  useEffect(() => {
    const switched = inspectorParentId.current !== session.thread?.id;
    inspectorParentId.current = session.thread?.id;
    if (switched) {
      setSideChatMaximized(false);
      setInspectorView(session.sideChat.thread || session.sideChat.submitting ? "chat" : "home");
    } else if (inspectorView === "chat" && !session.sideChat.thread && !session.sideChat.submitting) {
      setSideChatMaximized(false);
      setInspectorView("home");
    }
  }, [inspectorView, session.thread?.id, session.sideChat.submitting, session.sideChat.thread]);

  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      setInspectorOpen(true);
      void openSideChat().then((opened) => {
        if (opened) setInspectorView("chat");
      });
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [openSideChat, setInspectorOpen]);

  async function openConversationPath(path: string) {
    const resolvedPath = currentProjectPath
      ? resolveLinkedProjectPath(currentProjectPath, path)
      : null;
    if (!resolvedPath) throw new Error("相对文件路径需要先选择项目");
    if (/\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(resolvedPath)) {
      setConversationImage(resolvedPath);
      return;
    }
    if (currentProjectPath && (isPathWithinRoot(currentProjectPath, resolvedPath) || /\.(md|markdown)$/i.test(resolvedPath))) {
      setInspectorOpen(true);
      setInspectorView("files");
      openWorkspaceExplorer(resolvedPath);
      return;
    }
    await revealItemInDir(resolvedPath);
  }

  async function openResourceInExplorer(path: string) {
    const resolvedPath = currentProjectPath
      ? resolveLinkedProjectPath(currentProjectPath, path)
      : /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(path) && !path.split(/[\\/]/).some((part) => part === "..") ? path : null;
    if (!resolvedPath) throw new Error("相对文件路径需要先选择项目");
    await invoke("reveal_path_in_explorer", { path: resolvedPath });
  }

  const [conversationImage, setConversationImage] = useState<string | null>(null);
  function openPage(id: "skills" | PluginId) {
    setMainView(id);
    setSideChatMaximized(false);
    setCommandPanel(null);
    setModelPickerOpen(false);
  }

  return (
    <ImageAnnotationContext.Provider value={(image, text) => {
      setImages((current) => current.some((item) => (item.path ?? item.url ?? item.fileId) === (image.path ?? image.url ?? image.fileId)) ? current : [...current, image]);
      if (text) setDraft((current) => current ? `${current}\n\n${text}` : text);
      setMainView("conversation");
      setSideChatMaximized(false);
      setCommandNotice(text ? "图片与批注已加入草稿，请确认后发送。" : "草图已加入附件，请确认后发送。");
    }}>
    <main className="app-shell" data-theme={personalization.theme}>
      {conversationImage && <AttachmentPreviewDialog key={conversationImage} target={{ kind: "image", name: conversationImage.split(/[\\/]/).pop() || "图片", path: conversationImage }} readFile={session.readWorkspaceFile} onClose={() => setConversationImage(null)} onOpenPath={openResourceInExplorer} onOpenInExplorer={openResourceInExplorer} />}
      {sketchOpen && <AttachmentPreviewDialog sketchMode target={{ kind: "image", name: "草图.png", url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='800'%3E%3Crect width='1200' height='800' fill='%23101112'/%3E%3C/svg%3E" }} readFile={session.readWorkspaceFile} onClose={() => setSketchOpen(false)} />}
      <WindowTitleBar>
        <ContentWidthMenu value={personalization.contentWidth} busy={preferenceState === "loading" || preferenceState === "saving"} onChange={contentWidth => savePersonalization({ contentWidth })} />
      </WindowTitleBar>
      <ContextMenuPolicy projectPath={currentProjectPath} />
      <section
        ref={workspaceGridRef}
        className={`workspace-grid ${sidebarOpen ? "" : "sidebar-hidden"} ${inspectorOpen ? "" : "inspector-hidden"} ${resizingPanel ? "resizing" : ""} ${sideChatMaximized && (inspectorView === "chat" || inspectorView === "files") ? "inspector-maximized" : ""}`}
        style={sideChatMaximized && (inspectorView === "chat" || inspectorView === "files")
          ? { ...workspaceGridStyle, "--inspector-width": "0px", "--inspector-max-width": "100%" } as CSSProperties
          : workspaceGridStyle}
      >
        <aside className="sidebar panel">
          <nav className="sidebar-actions" aria-label="主要操作">
            <button className="sidebar-action sidebar-action-new" onClick={() => { setMainView("conversation"); startNewTask(); }} disabled={session.submitting || session.openingThreadId !== null || session.threadActionId !== null}>
              <MessageSquarePlus aria-hidden="true" />
              <span>新建对话</span>
            </button>
            <button type="button" className="sidebar-action" aria-current={mainView === "skills" ? "page" : undefined} onClick={() => openPage("skills")}>
              <Sparkles aria-hidden="true" />
              <span>技能</span>
            </button>
            {pluginPages.map(({ id, label, Icon }) => <button key={id} type="button" className="sidebar-action"
              aria-current={mainView === id ? "page" : undefined} onClick={() => openPage(id)}>
              <Icon /><span>{label}</span>
            </button>)}
          </nav>
          <ThreadHistoryList
            projects={sidebarProjects}
            key={session.codexHome}
            orderScope={session.codexHome}
            defaultProjectRoots={defaultProjectDirectory?.rootPaths}
            threads={session.history}
            readStates={session.historyReadStates}
            onMarkRead={session.markThreadRead}
            archived={session.historyArchived}
            activeThreadId={session.thread?.id ?? null}
            loading={session.historyLoading}
            error={session.historyError}
            disabled={session.submitting || session.openingThreadId !== null || session.threadActionId !== null}
            actionThreadId={session.threadActionId}
            runningThreadIds={session.runningThreadIds}
            hasMore={session.historyHasMore}
            onOpen={async (threadId) => {
              setMainView("conversation");
              setComposerIntent("default");
              const receipt = session.historyReadStates.get(threadId);
              if (await session.openThread(threadId) && receipt?.firstUnread) void session.markThreadRead(threadId, receipt, true);
            }}
            onRename={(threadId, name) => void session.renameThread(threadId, name)}
            onTogglePin={(thread) => void session.toggleThreadPin(thread)}
            onArchive={(threadId) => void session.archiveThread(threadId)}
            onUnarchive={(threadId) => void session.unarchiveThread(threadId)}
            onDelete={(threadId) => void session.deleteThread(threadId)}
            onShowArchived={session.showArchivedHistory}
            onLoadMore={() => void session.loadMoreHistory()}
          />
          <button className="sidebar-footer" onClick={() => openPreferences(updateNotice.badge ? "about" : "personalization")} aria-label={updateNotice.phase === "ready" ? "打开设置，更新已就绪" : updateNotice.version ? "打开设置，有新版本" : "打开设置"} title="设置">
            <Settings aria-hidden="true" />
            <span><strong>{activeChannel(settings)?.name ?? "未配置渠道"}</strong></span>
            {updateNotice.badge && <small className="update-notice">{updateNotice.badge}</small>}
          </button>
        </aside>

        <div
          className={`panel-resizer sidebar-resizer ${sidebarOpen ? "" : "collapsed"}`}
          role="separator"
          aria-label="调整左侧功能区宽度"
          aria-orientation="vertical"
          aria-valuenow={sidebarWidth}
          aria-valuemin={PANEL_LIMITS.sidebar.minimum}
          aria-valuemax={PANEL_LIMITS.sidebar.maximum}
          tabIndex={sidebarOpen ? 0 : -1}
          onKeyDown={(event) => sidebarOpen && resizePanelByKey(event, "sidebar")}
          onPointerDown={(event) => sidebarOpen && beginPanelResize(event, "sidebar")}
          onPointerMove={(event) => resizePanel(event, "sidebar")}
          onPointerUp={finishPanelResize}
          onPointerCancel={finishPanelResize}
        />

        <section className="conversation panel" data-content-width={personalization.contentWidth}>
          <header className="conversation-header" title={mainView === "conversation" && session.thread ? `Session ID：${session.thread.id}` : undefined}>
            <CompactIconButton className="drawer-toggle-left" onClick={() => setSidebarOpen((open) => !open)} label={sidebarOpen ? "隐藏左侧会话区" : "显示左侧会话区"} icon={<PanelLeft aria-hidden="true" />} />
            <strong title={mainView === "conversation" && session.thread ? threadFullTitle(session.thread) : undefined}>{page?.label ?? (mainView === "skills" ? "技能" : session.thread ? threadTitle(session.thread) : "新对话")}</strong>
            <CompactIconButton className="drawer-toggle-right" onClick={() => setInspectorOpen((open) => !open)} label={inspectorOpen ? "隐藏右侧功能区" : "显示右侧功能区"} icon={<PanelRight aria-hidden="true" />} />
          </header>
          {pluginPages.map(({ id, Panel }) => <AgentPluginPage key={id} Panel={Panel} active={mainView === id} askAgent={session.askPluginAgent}
            channelId={settings.activeChannelId} settings={conversation} loadModels={loadModels}
            onClose={() => setMainView("conversation")} />)}
          {page ? null : mainView === "skills" ? <SkillManagementPage key={session.codexHome} loadSkills={session.listSkills} revision={session.skillsRevision} codexHome={session.codexHome} setEnabled={setSkillEnabled} readSkillContent={session.extensions.readSkillContent} onOpenSkillPath={openResourceInExplorer} onChanged={session.extensionsChanged} onClose={() => setMainView("conversation")} /> : <>
          {session.turns.length > 0 ? (
            <ConversationTimeline
              key={session.thread?.id ?? "new"}
              turns={session.turns}
              running={session.running}
              retryingMessage={session.retryingMessage}
              threadId={session.thread?.id}
              readState={session.thread && !settingsOpen && !preferencesOpen && !sideChatMaximized && !session.historyArchived
                ? session.historyReadStates.get(session.thread.id) : undefined}
              onMarkRead={session.markThreadRead}
              forkDisabled={session.submitting || session.openingThreadId !== null || session.threadActionId !== null}
              onFork={(threadId, lastTurnId) => void session.forkThread(threadId, lastTurnId)}
              onEditMessage={editLastMessage}
              onAnswerQuestions={(text) => session.running ? session.steer(text) : session.send(text)}
              plansByTurnId={session.plansByTurnId}
              activeItemTurnIds={session.activeItemTurnIds}
              mcpProgressByItemId={session.mcpProgressByItemId}
              processEventsByTurnId={session.processEventsByTurnId}
              readFile={session.readWorkspaceFile}
              pathExists={session.pathExists}
              onOpenPath={openConversationPath}
              onOpenInExplorer={openResourceInExplorer}
              onOpenError={setUiError}
            />
          ) : (
            <div className="timeline"><EmptyWorkspace intent={composerIntent} onSelect={!session.thread && !session.running ? setComposerIntent : undefined} /></div>
          )}
          {session.turns.length > 0 && <PluginSlot slot="conversationDock" />}
          <div className="composer-wrap">
            <RuntimeNoticeBanner
              store={session.runtimeNoticeStore}
              threadId={session.thread?.id}
              onShowStatus={(destination) => openPreferences(destination)}
            />
            {session.error && <div className="composer-error" role="alert">{session.error}</div>}
            <TransientNotice key={session.thread?.id ?? "new"} message={uiError} onDismiss={() => setUiError("")} />
            <TransientNotice message={commandNotice} onDismiss={() => setCommandNotice("")} tone="success" />
            {!session.thread && <WorkspaceSelector
              path={pendingProjectPath}
              disabled={session.submitting || session.openingThreadId !== null}
              onChange={changeProject}
              onError={setUiError}
            />}
            <QueuedMessageList items={session.queuedTurns} running={session.running} canSteer={session.canSteer} readFile={session.readWorkspaceFile} onEdit={editQueuedTurn} onSteer={steerQueuedTurn} onRemove={session.removeQueued} onResume={() => void session.resumeQueued()} onError={(error) => setUiError(errorMessage(error))} />
            {composerIntent === "default" && session.threadGoal && <ComposerGoalStatus goal={session.threadGoal} onClear={() => void clearActiveGoal()} />}
            <div ref={composerRef} className="composer">
              <ComposerResizeHandle inputRef={composerInputRef} />
              {skills.length > 0 && <div className="mention-chips">
                {skills.map((skill) => <span className="skill-chip" key={skill.path} title={`${skill.name}\n${skill.path}`}>
                  <Sparkles aria-hidden="true" />
                  <span>{skill.name}</span>
                  <CompactIconButton className="inline-remove" label={`移除 Skill ${skill.name}`} icon={<X aria-hidden="true" />} onClick={() => toggleSkill(skill)} />
                </span>)}
              </div>}
              <AttachmentGallery
                files={mentions}
                images={images}
                readFile={session.readWorkspaceFile}
                onOpenPath={openConversationPath}
                onRemoveFile={(path) => setMentions((current) => current.filter((item) => item.path !== path))}
                onRemoveImage={(index) => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}
              />
              <textarea aria-label="任务内容" ref={composerInputRef} value={draft} onChange={(event) => {
                if (event.target.value) typing.input(); else typing.stop();
                setDraft(event.target.value); setUiError(""); setCommandNotice(""); setSlashMenuDismissed(false);
              }} onBlur={typing.stop} onPaste={(event) => void handleComposerPaste(event)} onKeyDown={handleComposerKeyDown}
                placeholder={session.running ? "输入下一条消息，当前回答完成后发送…"
                  : !currentProjectPath && defaultProjectDirectory?.error ? "工作目录不可用，请选择项目或在运行环境中更改位置"
                  : composerIntent === "goal" ? "描述你的目标，最好包含可衡量的结果…"
                  : composerIntent === "plan" ? "描述需要分析和规划的任务…"
                  : currentProjectPath ? "描述任务，输入 / 使用命令或 @ 引用文件…" : "正在准备默认项目目录…"} />
              {currentProjectPath && mentionQuery !== null && <FileMentionMenu query={mentionQuery} results={mentionResults} loading={mentionLoading} onSelect={selectMention} />}
              {slashMenuVisible && <SlashCommandMenu query={slashQuery ?? ""} selectedIndex={slashSelectedIndex} hasThread={Boolean(session.thread)} running={session.running} onSelect={(id) => void runSlashCommand(id)} />}
              {commandPanel === "skills" && <SkillPicker codexHome={session.codexHome} selected={skills} revision={session.skillsRevision} loadSkills={session.listSkills} onToggle={toggleSkill} onClose={() => setCommandPanel(null)} />}
              {commandPanel === "mcp" && <McpStatusPanel key={session.thread?.id} loadServers={session.listMcpServers} loginServer={session.loginMcpServer} reloadServers={session.reloadMcpServers} readResource={session.readMcpResource} readConfig={session.extensions.readMcpConfig} writeConfig={session.extensions.writeMcpConfig} revision={session.skillsRevision} onChanged={session.extensionsChanged} onClose={() => setCommandPanel(null)} />}
              {commandPanel === "review" && <ReviewPanel startReview={session.startReview} onStarted={() => { setCommandPanel(null); setCommandNotice("已在当前会话启动代码审查。"); }} onClose={() => setCommandPanel(null)} />}
              <div className="composer-toolbar">
                <div className="composer-tools">
                  <ComposerAddMenu
                    hasThread={Boolean(session.thread)}
                    running={session.running}
                    onSelectPaths={addDroppedPaths}
                    onCommand={(id) => void runSlashCommand(id, "", false)}
                    onError={setUiError}
                    onOpen={() => { setModelPickerOpen(false); setCommandPanel(null); setSlashMenuDismissed(true); }}
                  />
                  <PermissionModeSelector
                    key={JSON.stringify([session.thread?.id, currentProjectPath, session.codexHome])}
                    loadProfiles={session.listPermissionProfiles}
                    onError={setUiError}
                    disabled={Boolean(session.openingThreadId || session.threadActionId || session.submitting)}
                    canReview={session.threadSettings ? session.threadSettings.approvalPolicy !== "never" : permissionMode !== "full"}
                    value={permissionMode}
                    reviewer={approvalReviewer}
                    onChange={changePermissionMode}
                    onReviewerChange={changeApprovalReviewer}
                  />
                  {composerIntent !== "default" && <ComposerIntentControl intent={composerIntent} onClear={() => { setComposerIntent("default"); setCommandNotice(""); }} />}
                  {session.thread && <ContextUsageControl usage={session.tokenUsage} running={session.running} onCompact={() => runSlashCommand("compact", "", false)} />}
                  {session.activityLabel && <span role="status" className="composer-activity">{session.activityLabel}</span>}
                </div>
                <div className="composer-actions">
                  <div className="model-picker-anchor">
                    <button type="button" className="model-button" onClick={() => setModelPickerOpen((open) => !open)} aria-haspopup="dialog" aria-expanded={modelPickerOpen} title="选择模型与推理强度"><span>{conversation.modelId ? modelIdDisplayName(modelDisplayName ?? conversation.modelId) : "选择模型"}</span>{conversation.reasoningEffort && <small>{conversation.reasoningEffort}</small>}<ChevronDown className="chevron-icon" aria-hidden="true" /></button>
                    {modelPickerOpen && <ModelQuickPicker settings={conversation} loadModels={loadModels} onChange={changeModelSettings} onDisplayName={setModelDisplayName} onAdvanced={() => { setModelPickerOpen(false); setSettingsOpen(true); }} onClose={() => setModelPickerOpen(false)} />}
                  </div>
                  <SendModeControl
                    canSteer={session.canSteer}
                    hasDraft={Boolean(draft.trim() || mentions.length > 0 || images.length > 0)}
                    running={session.running}
                    executing={session.running && !session.activityLabel}
                    onInterrupt={session.canInterrupt ? session.interrupt : undefined}
                    onQueue={() => void submitWithMode("queue")}
                    onSteer={() => void submitWithMode("steer")}
                  />
                </div>
              </div>
            </div>
          </div>
          </>}
        </section>

        <div
          className={`panel-resizer inspector-resizer ${inspectorOpen ? "" : "collapsed"}`}
          role="separator"
          aria-label="调整右侧功能区宽度"
          aria-orientation="vertical"
          aria-valuenow={inspectorWidth}
          aria-valuemin={PANEL_LIMITS.inspector.minimum}
          aria-valuemax={PANEL_LIMITS.inspector.maximum}
          tabIndex={inspectorOpen ? 0 : -1}
          onKeyDown={(event) => inspectorOpen && resizePanelByKey(event, "inspector")}
          onPointerDown={(event) => {
            if (!inspectorOpen) return;
            if (sideChatMaximized) setSideChatMaximized(false);
            beginPanelResize(event, "inspector");
          }}
          onPointerMove={(event) => resizePanel(event, "inspector")}
          onPointerUp={finishPanelResize}
          onPointerCancel={finishPanelResize}
        />

        <aside className={`inspector panel ${inspectorView !== "home" ? "inspector-detail" : ""} ${inspectorView === "chat" ? "inspector-chat" : ""}`}>
          {inspectorView === "home" && <>
            <div className="inspector-heading"><strong>功能区</strong>
              <CompactIconButton className="drawer-close-overlay" onClick={() => setInspectorOpen(false)} label="收起功能区" icon={<PanelRight aria-hidden="true" />} />
            </div>
            {session.sideChat.error && <p className="error" role="alert">{session.sideChat.error}</p>}
            <div className="inspector-home" aria-label="右侧功能入口">
              <button type="button" className="inspector-feature-entry" onClick={() => {
                if (currentProjectPath) {
                  setInspectorOpen(true);
                  setInspectorView("files");
                  openWorkspaceExplorer();
                } else {
                  setInspectorView("files");
                }
              }}>
                <span className="inspector-feature-icon"><FolderOpen aria-hidden="true" /></span>
                <span><strong>项目文件</strong></span>
                <ChevronRight aria-hidden="true" />
              </button>
              <button type="button" className="inspector-feature-entry" onClick={() => { void session.sideChat.openChat().then((opened) => { if (opened) setInspectorView("chat"); }); }} disabled={session.sideChat.submitting || (!currentProjectPath && !session.sideChat.thread)}>
                <span className="inspector-feature-icon"><MessageCircle aria-hidden="true" /></span>
                <span><strong>侧边聊天</strong><small>独立对话，只读访问</small></span>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </>}
          {inspectorView === "files" && currentProjectPath ? (
            <WorkspaceExplorer rootPath={currentProjectPath} initialFilePath={workspaceExplorerInitialPath} maximized={sideChatMaximized} onToggleMaximize={() => toggleInspectorMaximized("files")} onClose={() => { setSideChatMaximized(false); setInspectorView("home"); }} readDirectory={session.readWorkspaceDirectory} readFile={session.readWorkspaceFile} watchPath={session.watchWorkspacePath}
              onRevealPath={(path) => openResourceInExplorer(path)}
              onAddToConversation={(path) => { addDroppedPaths([path]); setMainView("conversation"); setSideChatMaximized(false); setCommandNotice("文件已加入草稿，请确认后发送。"); }}
            />
          ) : inspectorView === "files" && <>
            <div className="inspector-heading inspector-detail-heading"><CompactIconButton onClick={() => setInspectorView("home")} label="返回功能区" icon={<ChevronLeft aria-hidden="true" />} /><strong>项目文件</strong></div>
            <div className="inspector-project-empty">项目路径尚未准备好。选择项目或等待默认工作区加载后，再从功能区打开项目文件。</div>
          </>}
          {inspectorView === "chat" && <SideChatPanel
            key={session.sideChat.thread?.id ?? session.thread?.id ?? "new"}
            chat={session.sideChat} loadModels={loadModels} maximized={sideChatMaximized}
            onToggleMaximize={toggleInspectorMaximized}
            onBack={() => { setSideChatMaximized(false); setInspectorView("home"); }}
            onClose={() => { setSideChatMaximized(false); void session.sideChat.close(); setInspectorView("home"); }}
          />}
        </aside>
      </section>

      {settingsOpen && <ModelSettingsPanel settings={conversation} providerSettings={settings} loadModels={loadModels} onManageChannels={() => { setSettingsOpen(false); openPreferences("providers"); }} switchDisabled={session.running || session.runningThreadCount > 0 || session.sideChat.anySubmitting} onClose={() => setSettingsOpen(false)} onSave={saveAdvancedModelSettings} />}
      {preferencesOpen && preferenceState !== "loading" && <PreferencesPanel
        updates={updateNotice}
        settings={personalization}
        providerSettings={providerSyncFailure?.settings ?? settings}
        onSaveProviderSettings={saveProviderSettings}
        providerSyncError={providerSyncFailure?.message}
        providerSwitchBlocked={session.running || session.runningThreadCount > 0 || session.sideChat.anySubmitting}
        initialSection={preferencesSection}
        codexHome={session.codexHome}
        codexHomeDisabled={session.runningThreadCount > 0 || session.submitting || session.sideChat.anySubmitting}
        hasQueuedTurns={session.hasQueuedTurns} acquireRuntimeChange={session.acquireRuntimeChange}
        windowsSandboxReadiness={session.windowsSandboxReadiness}
        noticeStore={session.runtimeNoticeStore}
        logStore={session.runtimeLogStore}
        sandboxSetup={session.sandboxSetup}
        onSetupWindowsSandbox={session.setupWindowsSandbox}
        onChangeHome={session.changeHome}
        workspace={defaultProjectDirectory}
        onWorkspaceChange={applyWorkspace}
        onClose={() => setPreferencesOpen(false)}
        onSave={savePersonalization}
      />}
      <ServerInteractionDialog store={session.interactionStore} />
    </main>
    </ImageAnnotationContext.Provider>
  );
}

export default App;
