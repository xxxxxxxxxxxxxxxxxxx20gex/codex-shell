// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ThreadHistoryList } from "../threads/ThreadHistoryList";
import { ModelQuickPicker } from "../models/ModelQuickPicker";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { afterEach, expect, it, vi } from "vitest";
import type { ProviderSettings } from "../models/types";
import { useAppController } from "./useAppController";
import { sendOrQueue } from "../runtime/useAgentSession";
import { ThreadRevertHistoryError } from "../runtime/useThreadRevert";
import type { KeyboardEvent } from "react";

const channelSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: "openai-1",
  channels: [{
    id: "openai-1",
    vendor: "openai",
    name: "OpenAI 官方",
    baseUrl: "https://api.openai.com/v1",
    catalog: { kind: "vendorDefault" },
    conversation: { modelId: "gpt-test", reasoningEffort: "low", reasoningSummary: null, verbosity: null, serviceTier: "default" },
  }],
};

const session = vi.hoisted(() => ({
  threadSettings: null as import("../approvals/permissionModes").ThreadPermissions | null,
  thread: { id: "thread-1", cwd: "C:/work" } as { id: string; cwd: string } | null,
  codexHome: "C:/CS",
  startNewTask: vi.fn(),
  skillsRevision: 0,
  listSkills: vi.fn(async () => []),
  turns: [{ id: "t", status: "completed", items: [{ type: "userMessage", id: "u" }] }],
  revertLastMessage: vi.fn(async () => {}),
  send: vi.fn(async () => true),
  canSteer: true,
  steer: vi.fn(async () => true),
  updateThreadSettings: vi.fn(async () => true),
  getThreadGoal: vi.fn(async () => null),
  acquireRuntimeChange: vi.fn(() => () => {}),
  restart: vi.fn(async () => true),
  listModels: vi.fn(async () => []),
  removeQueued: vi.fn(async () => {}),
}));
vi.mock("../runtime/useAgentSession", () => ({ useAgentSession: () => session, sendOrQueue: vi.fn() }));
vi.mock("../../shared/useDropPaths", () => ({ useDropPaths: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); vi.clearAllMocks(); session.thread = { id: "thread-1", cwd: "C:/work" }; session.codexHome = "C:/CS"; });

it("applies the new daily workspace only to ordinary drafts and leaves existing sessions and projects alone", () => {
  const { result, rerender } = renderHook(useAppController);
  const next = { rootPaths: ["C:/default", "D:/daily"], rootPath: "D:/daily", path: "D:/daily/2026-12-16", custom: true, error: null };
  act(() => result.current.applyWorkspace(next));
  expect(result.current.currentProjectPath).toBe("C:/work");
  session.thread = null;
  rerender();
  expect(result.current.currentProjectPath).toBe(next.path);
  act(() => result.current.changeProject("D:/OKR"));
  act(() => result.current.applyWorkspace({ ...next, custom: false, rootPath: "C:/default", path: "C:/default/2026-12-16" }));
  expect(result.current.currentProjectPath).toBe("D:/OKR");
  act(() => result.current.changeProject(null));
  expect(result.current.currentProjectPath).toBe("C:/default/2026-12-16");
});

it("refreshes the date for a new chat without letting a late read undo a directory switch", async () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  const today = { rootPaths: ["C:/default"], rootPath: "C:/default", path: "C:/default/2026-12-16", custom: false, error: null };
  const invoke = vi.fn().mockResolvedValue(today);
  vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
  await act(async () => { result.current.startNewTask(); });
  expect(invoke).toHaveBeenCalledWith("get_default_project_directory", {}, undefined);
  expect(result.current.currentProjectPath).toBe(today.path);
  await act(async () => {
    result.current.startNewTask();
    result.current.applyWorkspace({ ...today, rootPath: "D:/work", path: "D:/work/2026-12-16", custom: true });
  });
  expect(result.current.currentProjectPath).toBe("D:/work/2026-12-16");
});

it("immediately enrolls a homepage selection and restores a previously removed project", () => {
  session.thread = null;
  localStorage.setItem("codex-shell.sidebar-projects:c:/cs", JSON.stringify({ removed: ["d:/okr"], added: [] }));
  const { result, rerender } = renderHook(useAppController);
  act(() => result.current.changeProject("D:/OKR"));
  expect(result.current.pendingProjectPath).toBe("D:/OKR");
  expect(result.current.sidebarProjects.removed).toEqual([]);
  expect(result.current.sidebarProjects.added).toEqual(["d:/okr"]);
  act(() => result.current.sidebarProjects.remove("D:/OKR"));
  session.thread = { id: "created", cwd: "D:/OKR" };
  rerender();
  expect(result.current.sidebarProjects.removed).toEqual(["d:/okr"]);
  act(() => result.current.changeProject("D:/other"));
  expect(result.current.sidebarProjects.added).toEqual([]);
});

it("renders the selected project and its new session without waiting for a model reply", () => {
  session.thread = null;
  localStorage.setItem("codex-shell.sidebar-projects:c:/cs", JSON.stringify({ removed: ["d:/okr"], added: [] }));
  const noop = () => {};
  function Workbench() {
    const app = useAppController();
    const threads = session.thread ? [{ ...session.thread, name: "new session", preview: "", updatedAt: 1, section: null }] as Thread[] : [];
    return <><button onClick={() => app.changeProject("D:/OKR")}>首页选择</button><ThreadHistoryList projects={app.sidebarProjects} threads={threads} archived={false} activeThreadId={session.thread?.id ?? null} loading={false} error="" disabled={false} actionThreadId={null} runningThreadIds={new Set()} hasMore={false} onOpen={noop} onRename={noop} onTogglePin={noop} onArchive={noop} onUnarchive={noop} onDelete={noop} onShowArchived={noop} onLoadMore={noop} /></>;
  }
  const view = render(<Workbench />);
  fireEvent.click(screen.getByText("首页选择"));
  expect(screen.getByText("okr")).toBeTruthy();
  session.thread = { id: "new", cwd: "D:/OKR" };
  view.rerender(<Workbench />);
  expect(screen.getByRole("button", { name: "new session" })).toBeTruthy();
});

it("keeps project membership when clearing the composer selection", () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  act(() => result.current.changeProject("D:/new"));
  act(() => result.current.changeProject(null));
  expect(result.current.pendingProjectPath).toBeNull();
  expect(result.current.sidebarProjects.added).toEqual(["d:/new"]);
});

it("preserves the previous selection when project enrollment cannot be saved", () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  act(() => result.current.changeProject("D:/old"));
  const getItem = localStorage.getItem.bind(localStorage);
  vi.stubGlobal("localStorage", { getItem, setItem: () => { throw new Error("quota"); } });
  act(() => result.current.changeProject("D:/new"));
  expect(result.current.pendingProjectPath).toBe("D:/old");
  expect(result.current.sidebarProjects.error).toContain("无法保存");
});

it("does not save a project against an unknown runtime home", () => {
  session.thread = null;
  session.codexHome = "";
  const { result } = renderHook(useAppController);
  act(() => result.current.changeProject("D:/new"));
  expect(result.current.pendingProjectPath).toBeNull();
  expect(result.current.uiError).toContain("运行环境尚未准备好");
  expect(result.current.sidebarProjects.added).toEqual([]);
});

it("only revalidates selected skills when their source changes", async () => {
  const { result, rerender } = renderHook(useAppController);
  session.skillsRevision++;
  rerender();
  act(() => result.current.toggleSkill({ name: "image-gen", path: "C:/CS/skills/image-gen/SKILL.md" }));
  expect(session.listSkills).not.toHaveBeenCalled();
  session.codexHome = "D:/new";
  await act(async () => { rerender(); });
  expect(session.listSkills).toHaveBeenCalledOnce();
  expect(result.current.skills).toEqual([]);
  session.skillsRevision = 0;
});

it.each(["click", "Enter"])("preserves text, image annotations and attachments when selecting /skills via %s", async (method) => {
  const { result } = renderHook(useAppController);
  const text = "请调整图片\n图像：screen.png\n1. (x: 71.9%, y: 20.3%) 修改这里\n";
  const images = [{ name: "screen.png", url: "data:image/png;base64,AA==" }];
  const files = [{ name: "notes.md", path: "C:/work/notes.md" }];
  act(() => { result.current.setDraft(`${text}/skills`); result.current.setImages(images); result.current.setMentions(files); });
  expect(result.current.slashMenuVisible).toBe(true);
  await act(async () => {
    if (method === "click") await result.current.runSlashCommand("skills");
    else result.current.handleComposerKeyDown({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLTextAreaElement>);
  });
  expect(result.current.commandPanel).toBe("skills");
  expect(result.current.draft).toBe(text);
  act(() => result.current.toggleSkill({ name: "image-gen", path: "C:/skills/image-gen/SKILL.md" }));
  expect(result.current.draft).toBe(text);
  expect(result.current.images).toEqual(images);
  expect(result.current.mentions).toEqual(files);
  expect(result.current.skills).toHaveLength(1);
});

it("dismisses the slash menu with Escape without changing the draft", () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("保留正文\n/skills"));
  act(() => result.current.handleComposerKeyDown({ key: "Escape", nativeEvent: { isComposing: false }, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLTextAreaElement>));
  expect(result.current.draft).toBe("保留正文\n/skills");
  expect(result.current.slashMenuVisible).toBe(false);
});

it("consumes a standalone /skills but preserves drafts opened from the add menu", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("/skills"));
  await act(() => result.current.runSlashCommand("skills"));
  expect(result.current.draft).toBe("");
  act(() => result.current.setDraft("正文 /skills"));
  await act(() => result.current.runSlashCommand("skills", "", false));
  expect(result.current.draft).toBe("正文 /skills");
});

it("activates the advanced editor's chosen channel and only closes after restart succeeds", async () => {
  const { result } = renderHook(useAppController);
  const target = { ...channelSettings.channels[0], id: "openai-2", name: "Alternate" };
  act(() => { result.current.setSettings({ ...channelSettings, channels: [...channelSettings.channels, target] }); result.current.setSettingsOpen(true); });
  session.restart.mockResolvedValueOnce(false);
  await act(async () => { await expect(result.current.saveAdvancedModelSettings({ conversation: target.conversation, channelId: target.id, requiresRestart: true })).rejects.toThrow("配置已保存"); });
  expect(result.current.settings.activeChannelId).toBe(target.id);
  expect(result.current.settingsOpen).toBe(true);
  await act(() => result.current.saveAdvancedModelSettings({ conversation: target.conversation, channelId: target.id, requiresRestart: false }));
  expect(result.current.settingsOpen).toBe(false);
  expect(session.restart).toHaveBeenCalledTimes(2);
});

it("saves header width and settings edits without resetting each other", async () => {
  const { result } = renderHook(useAppController);
  expect(result.current.personalization.uiAnimations).toBe(true);
  await act(() => result.current.savePersonalization({ theme: "dark", customInstructions: "keep", uiAnimations: false }));
  await act(() => result.current.savePersonalization({ contentWidth: "wide" }));
  expect(result.current.personalization).toEqual({ theme: "dark", customInstructions: "keep", contentWidth: "wide", smartTitles: true, uiAnimations: false });
  await act(() => result.current.savePersonalization({ theme: "light", customInstructions: "edited" }));
  expect(result.current.personalization.contentWidth).toBe("wide");
});

it("opens settings on the requested section and reopens after closing", () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.openPreferences("providers"));
  expect(result.current.preferencesOpen).toBe(true);
  expect(result.current.preferencesSection).toBe("providers");
  act(() => result.current.openPreferences());
  expect(result.current.preferencesOpen).toBe(true);
  expect(result.current.preferencesSection).toBe("personalization");
  act(() => result.current.setPreferencesOpen(false));
  expect(result.current.preferencesOpen).toBe(false);
  act(() => result.current.openPreferences("runtime"));
  expect(result.current.preferencesOpen).toBe(true);
  expect(result.current.preferencesSection).toBe("runtime");
});

it("restores a message without overwriting an existing draft", () => {
  const { result } = renderHook(useAppController);
  const message = { type: "userMessage" as const, id: "u", clientId: null, content: [{ type: "text" as const, text: "original", text_elements: [] }] };
  act(() => result.current.editLastMessage(message));
  expect(result.current.draft).toBe("original");
  expect(result.current.commandNotice).toBe("");
  act(() => result.current.setDraft("new draft"));
  act(() => result.current.editLastMessage(message));
  expect(result.current.draft).toBe("new draft");
  expect(result.current.uiError).toContain("草稿");
});

it("reverts before resending the edited message", async () => {
  const { result } = renderHook(useAppController);
  const message = { type: "userMessage" as const, id: "u", clientId: null, content: [{ type: "text" as const, text: "original", text_elements: [] }] };
  act(() => result.current.editLastMessage(message));
  act(() => result.current.setDraft("edited"));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.revertLastMessage).toHaveBeenCalledWith("thread-1", "t");
  expect(session.send.mock.invocationCallOrder[0]).toBeGreaterThan(session.revertLastMessage.mock.invocationCallOrder[0]);
  expect(result.current.draft).toBe("");
});

it("keeps the edit draft when history revert fails", async () => {
  session.revertLastMessage.mockRejectedValueOnce(new Error("revert failed"));
  const { result } = renderHook(useAppController);
  act(() => result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [{ type: "text", text: "keep", text_elements: [] }] }));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.send).not.toHaveBeenCalled();
  expect(result.current.draft).toBe("keep");
  expect(result.current.editingMessage).not.toBeNull();
});

it("clears the edit target but keeps the draft when revert committed and hydration failed", async () => {
  session.revertLastMessage.mockRejectedValueOnce(new ThreadRevertHistoryError("offline"));
  const { result } = renderHook(useAppController);
  act(() => result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [{ type: "text", text: "keep", text_elements: [] }] }));
  await act(() => result.current.submitWithMode("queue"));
  expect(result.current.editingMessage).toBeNull();
  expect(result.current.draft).toBe("keep");
  expect(session.send).not.toHaveBeenCalled();
});

it.each(["queue", "steer"] as const)("preserves newer text and attachments after %s confirmation", async (mode) => {
  const { result } = renderHook(useAppController);
  act(() => { result.current.setDraft("A"); result.current.setImages([{ name: "old", path: "C:/old.png" }]); });
  let finish!: (value: boolean) => void;
  const response = new Promise<boolean>(resolve => { finish = resolve; });
  if (mode === "queue") vi.mocked(sendOrQueue).mockReturnValueOnce(response);
  else session.steer.mockReturnValueOnce(response);
  let done!: Promise<void>;
  act(() => { done = result.current.submitWithMode(mode); });
  act(() => { result.current.setDraft("B"); result.current.setImages(current => [...current, { name: "new", path: "C:/new.png" }]); });
  await act(async () => { finish(true); await done; });
  expect(result.current.draft).toBe("B");
  expect(result.current.images.map(image => image.name)).toEqual(["new"]);
});

it("keeps both messages if typing begins during withdrawal", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setSettings(channelSettings));
  const queued = { id: "queued", text: "original", mentions: [], images: [], skills: [], collaborationMode: "default" as const,
    settings: { ...channelSettings.channels[0].conversation, modelId: "old" }, permissionMode: "read" as const, approvalReviewer: "user" as const };
  await act(async () => {
    const done = result.current.editQueuedTurn(queued);
    result.current.setDraft("new");
    await done;
  });
  expect(result.current.draft).toContain("original");
  expect(result.current.draft).toContain("new");
  expect(result.current.conversation.modelId).toBe("gpt-test");
  expect(session.updateThreadSettings).not.toHaveBeenCalled();
  expect(result.current.permissionMode).toBe("full");
});

it("does not move a queued message into the draft when native cancellation fails", async () => {
  session.removeQueued.mockRejectedValueOnce(new Error("cannot cancel"));
  const { result } = renderHook(useAppController);
  const queued = { id: "queued", text: "original", mentions: [], images: [], skills: [], collaborationMode: "default" as const };
  await act(async () => { await expect(result.current.editQueuedTurn(queued)).rejects.toThrow("cannot cancel"); });
  expect(result.current.draft).toBe("");
});

it("keeps the catalog mounted through model and effort writes but reloads for a new vendor", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setSettings(channelSettings));
  const picker = () => <ModelQuickPicker settings={result.current.conversation} loadModels={result.current.loadModels} onChange={result.current.changeModelSettings} onClose={vi.fn()} />;
  const view = render(picker());
  const button = await screen.findByRole("button", { name: "gpt-6-sol" });
  await act(async () => { fireEvent.click(button); });
  view.rerender(picker());
  expect(session.listModels).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "gpt-6-sol" })).toBe(button);
  act(() => result.current.setSettings({ ...channelSettings, channels: [{ ...channelSettings.channels[0], vendor: "deepseek" }] }));
  view.rerender(picker());
  await screen.findByText("暂无可选模型");
  expect(session.listModels).toHaveBeenCalledTimes(2);
});

it.each(["full", "workspace", "read"] as const)("preserves %s permission when switching model and effort", async (mode) => {
  session.threadSettings = {
    activePermissionProfile: { id: { full: ":danger-full-access", workspace: ":workspace", read: ":read-only" }[mode], extends: null },
    sandboxPolicy: { type: "readOnly", networkAccess: false }, approvalPolicy: "never", approvalsReviewer: "user",
  };
  const { result } = renderHook(useAppController);
  act(() => result.current.setSettings(channelSettings));
  session.updateThreadSettings.mockClear();
  await act(() => result.current.changeModelSettings({ ...result.current.conversation, modelId: "other-model", reasoningEffort: "high" }));
  expect(result.current.permissionMode).toBe(mode);
  expect(session.updateThreadSettings).toHaveBeenCalledWith({ model: "other-model", effort: "high", summary: null, serviceTier: null });
  session.threadSettings = null;
});
it("does not clear identical text retyped while the first send is pending", async () => {
  const { result } = renderHook(useAppController);
  vi.mocked(sendOrQueue).mockResolvedValueOnce(true);
  act(() => result.current.setDraft("same"));
  await act(async () => {
    const sent = result.current.submitWithMode("queue");
    result.current.setDraft("");
    result.current.setDraft("same");
    await sent;
  });
  expect(result.current.draft).toBe("same");
});
