import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  Archive,
  ArchiveRestore,
  Copy,
  FilePenLine,
  Mail,
  MailOpen,
  X,
  FolderPlus,
  Folder,
  FolderOpen,
  History,
  Pin,
  Trash2,
} from "lucide-react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadReadState } from "../../generated/app-server/v2/ThreadReadState";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { ContextMenu, type ContextMenuAction } from "../../shared/ContextMenu";
import { writeClipboardText } from "./clipboard";
import { SessionActionConfirmDialog } from "./SessionActionConfirmDialog";
import { useHistoryOrder } from "./useHistoryOrder";
import { useHistoryDrag } from "./useHistoryDrag";
import { historyGroupKey, historyGroups, historyProjectKey } from "./historyGroups";
import type { useSidebarProjects } from "./useSidebarProjects";
import {
  isThreadPinned,
  threadReference,
  threadReferenceKind,
  threadTitle,
  threadFullTitle,
  threadBranchDepth,
} from "./threadPresentation";

interface Props {
  projects: ReturnType<typeof useSidebarProjects>;
  orderScope?: string;
  defaultProjectRoots?: readonly string[];
  threads: Thread[];
  readStates?: ReadonlyMap<string, ThreadReadState>;
  onMarkRead?: (threadId: string, receipt: ThreadReadState, read: boolean) => Promise<void>;
  archived: boolean;
  activeThreadId: string | null;
  loading: boolean;
  error: string;
  disabled: boolean;
  actionThreadId: string | null;
  runningThreadIds: ReadonlySet<string>;
  hasMore: boolean;
  onOpen: (threadId: string) => void;
  onRename: (threadId: string, name: string) => void;
  onTogglePin: (thread: Thread) => void;
  onArchive: (threadId: string) => void;
  onUnarchive: (threadId: string) => void;
  onDelete: (threadId: string) => void;
  onShowArchived: (archived: boolean) => void;
  onLoadMore: () => void;
}

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

interface ThreadMenuState {
  threadId: string;
  x: number;
  y: number;
  anchor: HTMLElement;
}

export function ThreadHistoryList(props: Props) {
  const projects = props.projects;
  const viewToggle = useRef<HTMLButtonElement>(null);
  const hiddenPaths = new Set(projects.removed);
  const visibleThreads = props.threads.filter(thread => !hiddenPaths.has(historyProjectKey(thread.cwd)));
  const defaultRoots = useMemo(() => new Set(props.defaultProjectRoots?.map(historyProjectKey)), [props.defaultProjectRoots]);
  const order = useHistoryOrder(props.threads, props.orderScope ?? "default", props.archived, defaultRoots);
  const orderedThreads = order.ordered;
  const groups = historyGroups(orderedThreads.filter(thread => !hiddenPaths.has(historyProjectKey(thread.cwd))), visibleThreads, defaultRoots, props.archived ? [] : projects.added, projects.order);
  const isPinnedProject = (path: string) => projects.pinned.includes(historyProjectKey(path));
  groups.sort((a, b) => Number(b.key.startsWith("project:") && isPinnedProject(b.path)) - Number(a.key.startsWith("project:") && isPinnedProject(a.path)));
  const canReorder = !props.archived && !props.disabled && !props.loading && !props.actionThreadId;
  const dragScope = `${props.orderScope ?? "default"}:${props.archived}:${JSON.stringify(props.defaultProjectRoots)}`;
  const drag = useHistoryDrag(visibleThreads.map(thread => ({ id: thread.id, group: historyGroupKey(thread, defaultRoots) })), canReorder, order.move, "data-history-thread", dragScope);
  const projectGroups = groups.filter(group => group.key.startsWith("project:"));
  function moveProject(source: string, target: string, after: boolean) {
    if (!canReorder) return;
    projects.move(source, target, after, projectGroups.map(group => historyProjectKey(group.path)));
  }
  const projectDrag = useHistoryDrag(projectGroups.map(group => ({ id: historyProjectKey(group.path), group: isPinnedProject(group.path) ? "pinned-projects" : "projects" })), canReorder, moveProject, "data-history-project", dragScope);
  const [projectMenu, setProjectMenu] = useState<{ path: string; scope: string; x: number; y: number; anchor: HTMLElement } | null>(null);
  if (projectMenu && (projectMenu.scope !== dragScope || !projectGroups.some(group => group.path === projectMenu.path))) setProjectMenu(null);
  const closeProjectMenu = useCallback(() => setProjectMenu(null), []);
  const [copyFeedback, setCopyFeedback] = useState<{ threadId: string; label: string } | null>(null);
  const [menu, setMenu] = useState<ThreadMenuState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Thread | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  function neighbor(thread: Thread, direction: number) {
    const members = groups.find((group) => group.key === historyGroupKey(thread, defaultRoots))!.threads;
    return members[members.findIndex((item) => item.id === thread.id) + direction];
  }

  useEffect(() => {
    if (!copyFeedback) return;
    const timeout = window.setTimeout(() => setCopyFeedback(null), 1_800);
    return () => window.clearTimeout(timeout);
  }, [copyFeedback]);

  function rename(thread: Thread) {
    const name = window.prompt("重命名会话", threadFullTitle(thread));
    if (name?.trim() && name.trim() !== threadFullTitle(thread)) props.onRename(thread.id, name);
  }

  function confirmPendingDelete() {
    if (!pendingDelete) return;
    setPendingDelete(null);
    props.onDelete(pendingDelete.id);
  }

  async function copyReference(thread: Thread) {
    const kind = threadReferenceKind(thread);
    try {
      await writeClipboardText(threadReference(thread));
      setCopyFeedback({ threadId: thread.id, label: `已复制 Session ${kind}` });
    } catch {
      setCopyFeedback({ threadId: thread.id, label: "复制失败" });
    }
  }

  function openMenu(event: MouseEvent<HTMLDivElement>, threadId: string) {
    setProjectMenu(null);
    event.preventDefault();
    const row = event.currentTarget;
    // The ContextMenu key and Shift+F10 can report 0,0; anchor those menus to the row instead.
    const bounds = row.getBoundingClientRect();
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    const focused = document.activeElement instanceof HTMLElement && row.contains(document.activeElement) ? document.activeElement : null;
    setMenu({
      threadId,
      x: fromKeyboard ? bounds.right - 8 : event.clientX,
      y: fromKeyboard ? bounds.bottom - 4 : event.clientY,
      anchor: focused ?? row.querySelector<HTMLElement>("button:not(:disabled)") ?? row,
    });
  }

  function menuActions(thread: Thread): ContextMenuAction[] {
    const busy = props.disabled || props.actionThreadId === thread.id;
    const running = props.runningThreadIds.has(thread.id);
    const receipt = props.readStates?.get(thread.id);
    const markRead = props.onMarkRead;
    return [
      { label: threadReferenceKind(thread) === "路径" ? "复制 Session 路径" : "复制 Session ID", icon: <Copy aria-hidden="true" />, run: () => copyReference(thread) },
      ...(!props.archived && receipt && markRead ? [{
        label: receipt.firstUnread ? "标为已读" : "标为未读",
        icon: receipt.firstUnread ? <MailOpen aria-hidden="true" /> : <Mail aria-hidden="true" />,
        disabled: busy,
        run: () => markRead(thread.id, receipt, !!receipt.firstUnread),
      }] : []),
      props.archived
        ? { label: "恢复 Session", icon: <ArchiveRestore aria-hidden="true" />, disabled: busy, run: () => props.onUnarchive(thread.id) }
        : { label: "重命名", icon: <FilePenLine aria-hidden="true" />, disabled: busy, run: () => rename(thread) },
      { label: "永久删除", icon: <Trash2 aria-hidden="true" />, disabled: busy || running, run: () => setPendingDelete(thread) },
    ];
  }

  const menuThread = menu ? visibleThreads.find((thread) => thread.id === menu.threadId) : undefined;

  function removeProject(path: string) {
    if (projects.remove(path)) viewToggle.current?.focus();
  }

  function renderThreads(group: (typeof groups)[number]) {
    return group.threads.map((thread) => {
      const busy = props.disabled || props.actionThreadId === thread.id;
      const running = props.runningThreadIds.has(thread.id);
      const menuOpen = menu?.threadId === thread.id;
      const feedback = copyFeedback?.threadId === thread.id ? copyFeedback.label : null;
      return (
        <div className={`thread-row ${thread.id === props.activeThreadId ? "active" : ""} ${running ? "running" : ""} ${thread.forkedFromId ? "branched" : ""} ${menuOpen ? "action-open" : ""}`} style={{ "--thread-depth": Math.min(2, threadBranchDepth(thread, group.threads)) } as CSSProperties} key={thread.id} onContextMenu={(event) => openMenu(event, thread.id)}
          data-history-thread={thread.id}
        >
          {drag.target?.id === thread.id && <span aria-hidden="true" className={`thread-drop-marker ${drag.target.after ? "after" : "before"}`} />}
          <button
            className="thread-main"
            onPointerDown={(event) => drag.pointerDown(event, thread.id)}
            onPointerMove={drag.pointerMove}
            onPointerUp={drag.pointerUp}
            onPointerCancel={drag.cancel}
            onLostPointerCapture={drag.cancel}
            onDragStart={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              if (!canReorder || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
              event.preventDefault();
              const target = neighbor(thread, event.key === "ArrowUp" ? -1 : 1);
              if (target) order.move(thread.id, target.id, event.key === "ArrowDown");
            }}
            aria-keyshortcuts={canReorder ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
            aria-current={thread.id === props.activeThreadId ? "page" : undefined}
            disabled={busy || props.archived}
            onClick={() => { if (!drag.consumeClick()) props.onOpen(thread.id); }}
            title={props.archived
              ? `${threadFullTitle(thread)}\n${dateFormatter.format(new Date(thread.updatedAt * 1000))}\n恢复 Session 后可打开`
              : `${threadFullTitle(thread)}\n${thread.cwd}\n${dateFormatter.format(new Date(thread.updatedAt * 1000))}\n在组内拖动调整顺序，或按 Alt+↑ / Alt+↓`}
          >
            <span className="thread-copy">
              <span className="thread-title">{isThreadPinned(thread) && <Pin className="thread-pin-indicator" aria-hidden="true" fill="currentColor" />}<span className="thread-title-text">{threadTitle(thread)}</span></span>
              {!running && !props.archived && props.readStates?.get(thread.id)?.firstUnread && <span className="thread-unread" role="img" aria-label="未读" />}
              {(feedback || running) && <small role="status" className={feedback ? "thread-feedback" : undefined}>{feedback ?? "运行中"}</small>}
            </span>
          </button>
          <div className={`thread-actions ${menuOpen ? "menu-open" : ""}`}>
            {props.archived ? (
              <CompactIconButton className="thread-action-button" disabled={busy} onClick={() => props.onUnarchive(thread.id)} label="恢复 Session" icon={<ArchiveRestore aria-hidden="true" />} />
            ) : <>
              <CompactIconButton className="thread-action-button" disabled={busy} onClick={() => props.onTogglePin(thread)} label={isThreadPinned(thread) ? "取消置顶" : "置顶"} icon={<Pin aria-hidden="true" fill={isThreadPinned(thread) ? "currentColor" : "none"} />} />
              <CompactIconButton className="thread-action-button" disabled={busy || running} onClick={() => props.onArchive(thread.id)} label={running ? "运行中无法归档" : "归档"} icon={<Archive aria-hidden="true" />} />
            </>}
          </div>
        </div>
      );
    });
  }

  return (
    <>
      <div className="history-toolbar">
        <CompactIconButton
          ref={viewToggle}
          className={props.archived ? "history-archive-active" : undefined}
          label={props.archived ? "返回会话列表" : "查看归档会话"}
          icon={props.archived ? <Archive aria-hidden="true" /> : <History aria-hidden="true" />}
          onClick={() => props.onShowArchived(!props.archived)}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const archived = event.key === "ArrowRight";
            if (archived !== props.archived) props.onShowArchived(archived);
          }}
        />
        <CompactIconButton label="添加项目" icon={<FolderPlus aria-hidden="true" />} disabled={projects.choosing} onClick={() => void projects.add()} />
      </div>
      <nav className="thread-list" aria-label={props.archived ? "已归档会话" : "本地历史会话"}>
        {order.error && <p className="sidebar-error" role="alert">{order.error}</p>}
        {projects.error && <p className="sidebar-error" role="alert">{projects.error}</p>}
        {props.error && <p className="sidebar-error">{props.error}</p>}
        {!props.error && !props.loading && groups.length === 0 && (
          <p className="sidebar-empty">{props.archived ? "暂无归档会话" : "暂无会话"}</p>
        )}
        {groups.map((group) => group.key === "ordinary" ? (
          <Fragment key={`${props.orderScope ?? "default"}:${props.archived}:${group.key}`}>{renderThreads(group)}</Fragment>
        ) : <details className={`history-project ${group.pinned ? "pinned" : "project"}`} key={`${props.orderScope ?? "default"}:${props.archived}:${group.key}`} open aria-label={group.label} data-history-project={group.pinned ? undefined : historyProjectKey(group.path)}>
          <summary className="history-project-heading" title={group.pinned ? "置顶会话" : `${group.path}\n拖动调整项目顺序，或按 Alt+↑ / Alt+↓`}
            onContextMenu={event => {
              if (group.pinned) return;
              event.preventDefault();
              setMenu(null);
              const bounds = event.currentTarget.getBoundingClientRect();
              const keyboard = event.clientX === 0 && event.clientY === 0;
              setProjectMenu({ path: group.path, scope: dragScope, x: keyboard ? bounds.left : event.clientX, y: keyboard ? bounds.bottom : event.clientY, anchor: event.currentTarget });
            }}
            aria-keyshortcuts={!group.pinned && canReorder ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
            onPointerDown={event => {
              if (!group.pinned && !(event.target as Element).closest("button")) projectDrag.pointerDown(event, historyProjectKey(group.path));
            }}
            onPointerMove={projectDrag.pointerMove}
            onPointerUp={projectDrag.pointerUp}
            onPointerCancel={projectDrag.cancel}
            onLostPointerCapture={projectDrag.cancel}
            onDragStart={event => event.preventDefault()}
            onClick={event => { if (projectDrag.consumeClick()) event.preventDefault(); }}
            onKeyDown={event => {
              if (event.target !== event.currentTarget || group.pinned || !canReorder || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
              event.preventDefault();
              const peers = projectGroups.filter(item => isPinnedProject(item.path) === isPinnedProject(group.path));
              const target = peers[peers.indexOf(group) + (event.key === "ArrowUp" ? -1 : 1)];
              if (target) moveProject(group.path, target.path, event.key === "ArrowDown");
            }}
          >
            {group.pinned ? <Pin aria-hidden="true" /> : <><Folder className="history-folder-closed" aria-hidden="true" /><FolderOpen className="history-folder-open" aria-hidden="true" /></>}
            <span>{group.label}</span>
            {!group.pinned && projectDrag.target?.id === historyProjectKey(group.path) && <span aria-hidden="true" className={`project-drop-marker ${projectDrag.target.after ? "after" : "before"}`} />}
            {!group.pinned && isPinnedProject(group.path) && <Pin aria-label="已置顶项目" />}
          </summary>
          {group.threads.length === 0 && <p className="sidebar-empty">暂无会话</p>}
          {renderThreads(group)}
        </details>)}
        {props.hasMore && <button className="load-more" disabled={props.loading} onClick={props.onLoadMore}>{props.loading ? "加载中…" : "加载更多"}</button>}
      </nav>
      {menu && menuThread && <ContextMenu label="会话操作" x={menu.x} y={menu.y} anchor={menu.anchor} actions={menuActions(menuThread)} onClose={closeMenu} onError={() => setCopyFeedback({ threadId: menuThread.id, label: "操作失败" })} />}
      {projectMenu && projectMenu.scope === dragScope && projectGroups.some(group => group.path === projectMenu.path) && <ContextMenu label="项目操作" x={projectMenu.x} y={projectMenu.y} anchor={projectMenu.anchor} onClose={closeProjectMenu} onError={closeProjectMenu} actions={[
        { label: isPinnedProject(projectMenu.path) ? "取消置顶" : "置顶", icon: <Pin aria-hidden="true" />, disabled: !canReorder, run: () => projects.togglePin(projectMenu.path) },
        { label: "从侧栏移除（保留文件和会话）", icon: <X aria-hidden="true" />, run: () => removeProject(projectMenu.path) },
      ]} />}
      {pendingDelete && (
        <SessionActionConfirmDialog
          thread={pendingDelete}
          onCancel={() => setPendingDelete(null)}
          onConfirm={confirmPendingDelete}
        />
      )}
    </>
  );
}
