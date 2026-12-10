import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Copy,
  FilePenLine,
  EyeOff,
  MessageSquare,
  Folder,
  FolderOpen,
  Pin,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { ContextMenu, type ContextMenuAction } from "../../shared/ContextMenu";
import { writeClipboardText } from "./clipboard";
import { SessionActionConfirmDialog } from "./SessionActionConfirmDialog";
import { useHistoryOrder } from "./useHistoryOrder";
import { useHistoryDrag } from "./useHistoryDrag";
import { historyGroupKey, historyGroups, historyProjectKey } from "./historyGroups";
import { useHiddenProjects } from "./useHiddenProjects";
import {
  isThreadPinned,
  threadReference,
  threadReferenceKind,
  threadTitle,
  threadFullTitle,
  threadBranchDepth,
} from "./threadPresentation";

interface Props {
  orderScope?: string;
  defaultProjectRoot?: string;
  threads: Thread[];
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
  const hidden = useHiddenProjects(props.orderScope ?? "default");
  const historyToggle = useRef<HTMLButtonElement>(null);
  const hiddenPaths = new Set(hidden.paths);
  const visibleThreads = props.threads.filter(thread => !hiddenPaths.has(historyProjectKey(thread.cwd)));
  const order = useHistoryOrder(props.threads, props.orderScope ?? "default", props.archived, props.defaultProjectRoot);
  const orderedThreads = order.ordered;
  const groups = historyGroups(orderedThreads.filter(thread => !hiddenPaths.has(historyProjectKey(thread.cwd))), visibleThreads, props.defaultProjectRoot);
  const canReorder = !props.archived && !props.disabled && !props.loading && !props.actionThreadId;
  const drag = useHistoryDrag(visibleThreads, canReorder, order.move, props.defaultProjectRoot);
  const [copyFeedback, setCopyFeedback] = useState<{ threadId: string; label: string } | null>(null);
  const [menu, setMenu] = useState<ThreadMenuState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Thread | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  function neighbor(thread: Thread, direction: number) {
    const members = groups.find((group) => group.key === historyGroupKey(thread, props.defaultProjectRoot))!.threads;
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
    return [
      { label: threadReferenceKind(thread) === "路径" ? "复制 Session 路径" : "复制 Session ID", icon: <Copy aria-hidden="true" />, run: () => copyReference(thread) },
      props.archived
        ? { label: "恢复 Session", icon: <ArchiveRestore aria-hidden="true" />, disabled: busy, run: () => props.onUnarchive(thread.id) }
        : { label: "重命名", icon: <FilePenLine aria-hidden="true" />, disabled: busy, run: () => rename(thread) },
      ...(!props.archived ? [
        { label: "上移", icon: <ArrowUp aria-hidden="true" />, disabled: !canReorder || !neighbor(thread, -1), run: () => { const target = neighbor(thread, -1); if (target) order.move(thread.id, target.id, false); } },
        { label: "下移", icon: <ArrowDown aria-hidden="true" />, disabled: !canReorder || !neighbor(thread, 1), run: () => { const target = neighbor(thread, 1); if (target) order.move(thread.id, target.id, true); } },
        ...(order.customized ? [{ label: "重置手动排序", icon: <RotateCcw aria-hidden="true" />, disabled: !canReorder, run: order.reset }] : []),
      ] : []),
      { label: "永久删除", icon: <Trash2 aria-hidden="true" />, disabled: busy || running, run: () => setPendingDelete(thread) },
    ];
  }

  const menuThread = menu ? visibleThreads.find((thread) => thread.id === menu.threadId) : undefined;

  function setProjectHidden(path: string, value: boolean) {
    if (hidden.setHidden(path, value)) historyToggle.current?.focus();
  }

  return (
    <>
      <div className="section-heading">
        <button ref={historyToggle} className="history-view-toggle" onClick={() => props.onShowArchived(!props.archived)}>{props.archived ? "已归档" : "本地历史"}<ChevronDown aria-hidden="true" className="chevron-icon" /></button>
      </div>
      <nav className="thread-list" aria-label="本地历史会话">
        {order.error && <p className="sidebar-error" role="alert">{order.error}</p>}
        {hidden.error && <p className="sidebar-error" role="alert">{hidden.error}</p>}
        {props.error && <p className="sidebar-error">{props.error}</p>}
        {!props.error && !props.loading && props.threads.length === 0 && (
          <p className="sidebar-empty">{props.archived ? "当前没有已归档 Session。" : "本机还没有栖舟历史会话。"}</p>
        )}
        {groups.map((group) => <details className="history-project" key={`${props.orderScope ?? "default"}:${props.archived}:${group.key}`} open aria-label={group.label}>
          <summary className="history-project-heading" title={group.pinned ? "置顶会话" : group.key === "ordinary" ? "普通对话" : group.path}>
            {group.pinned ? <Pin aria-hidden="true" /> : group.key === "ordinary" ? <MessageSquare aria-hidden="true" /> : <><Folder className="history-folder-closed" aria-hidden="true" /><FolderOpen className="history-folder-open" aria-hidden="true" /></>}
            <span>{group.label}</span>
            {!group.pinned && group.key !== "ordinary" && <CompactIconButton className="history-project-hide" label={`从侧栏隐藏 ${group.label}`} title="从侧栏隐藏（保留文件和会话）" icon={<EyeOff aria-hidden="true" />} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setProjectHidden(group.path, true); }} />}
          </summary>
          {group.threads.map((thread) => {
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
        })}</details>)}
        {props.hasMore && <button className="load-more" disabled={props.loading} onClick={props.onLoadMore}>{props.loading ? "加载中…" : "加载更多"}</button>}
        {hidden.paths.length > 0 && <details className="history-project history-hidden-projects">
          <summary className="history-project-heading"><EyeOff aria-hidden="true" /><span>已隐藏项目（{hidden.paths.length}）</span></summary>
          {hidden.paths.map(path => <div className="history-hidden-row" key={path}><span>{path}</span><button type="button" onClick={() => setProjectHidden(path, false)} aria-label={`恢复项目 ${path}`}>恢复</button></div>)}
        </details>}
      </nav>
      {menu && menuThread && <ContextMenu label="会话操作" x={menu.x} y={menu.y} anchor={menu.anchor} actions={menuActions(menuThread)} onClose={closeMenu} onError={() => setCopyFeedback({ threadId: menuThread.id, label: "操作失败" })} />}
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
