// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FsReadDirectoryEntry } from "../../generated/app-server/v2/FsReadDirectoryEntry";
import { ContentWidthMenu } from "../layout/ContentWidthMenu";
import type { DisposeWorkspaceWatch } from "../runtime/useWorkspaceFiles";
import { WorkspaceExplorer } from "./WorkspaceExplorer";

describe("WorkspaceExplorer", () => {
  afterEach(cleanup);
  it("leaves the explorer open until Escape is no longer handled by the width menu", async () => {
    const onClose = vi.fn();
    render(<>
      <ContentWidthMenu value="standard" busy={false} onChange={vi.fn()} />
      <WorkspaceExplorer rootPath="C:/work" maximized={false} onToggleMaximize={vi.fn()} onClose={onClose}
        readDirectory={async () => [{ fileName: "notes.txt", isDirectory: false, isFile: true }]}
        readFile={async () => ""} watchPath={async () => () => {}} />
    </>);
    await screen.findByText("notes.txt");
    const trigger = screen.getByRole("button", { name: "预览宽度：标准" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("menuitemradio", { checked: true }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("ignores a late folder read and releases a watch registered after collapse", async () => {
    const folder = { fileName: "src", isDirectory: true, isFile: false };
    const file = { fileName: "fresh.txt", isDirectory: false, isFile: true };
    let resolveRead!: (entries: FsReadDirectoryEntry[]) => void;
    let resolveWatch!: (dispose: DisposeWorkspaceWatch) => void;
    const dispose = vi.fn();
    const readDirectory = vi.fn<() => Promise<FsReadDirectoryEntry[]>>()
      .mockResolvedValueOnce([folder]).mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }))
      .mockResolvedValueOnce([file]);
    const watchPath = vi.fn<() => Promise<DisposeWorkspaceWatch>>()
      .mockResolvedValueOnce(vi.fn()).mockImplementationOnce(() => new Promise(resolve => { resolveWatch = resolve; }))
      .mockResolvedValueOnce(vi.fn());
    render(<WorkspaceExplorer rootPath="C:/work" maximized={false} onToggleMaximize={() => {}} onClose={() => {}}
      readDirectory={readDirectory} readFile={async () => ""} watchPath={watchPath} />);
    const row = await screen.findByRole("button", { name: "src" });
    fireEvent.click(row);
    fireEvent.click(row);
    fireEvent.click(row);
    await screen.findByText("fresh.txt");
    await act(async () => { resolveRead([{ ...file, fileName: "stale.txt" }]); resolveWatch(dispose); });
    expect(dispose).toHaveBeenCalledOnce();
    expect(screen.queryByText("stale.txt")).toBeNull();
    expect(screen.getByText("fresh.txt")).toBeTruthy();
  });
  it("previews a Markdown file outside the project without loading fictitious project folders", async () => {
    const readDirectory = vi.fn(async () => []);
    const readFile = vi.fn(async () => btoa("# External skill"));
    render(<WorkspaceExplorer rootPath="C:/work" initialFilePath="C:/skills/amap/SKILL.md" maximized={false} onToggleMaximize={() => {}} onClose={() => {}}
      readDirectory={readDirectory} readFile={readFile} watchPath={async () => () => {}} />);
    await screen.findByText("# External skill");
    expect(readFile).toHaveBeenCalledWith("C:/skills/amap/SKILL.md");
    expect(readDirectory.mock.calls).toEqual([["C:/work"]]);
  });
  it("highlights and reveals the current file across Windows path separator differences", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const readDirectory = vi.fn(async (path: string) => path === "C:\\work"
      ? [{ fileName: "images", isDirectory: true, isFile: false }]
      : [{ fileName: "map.png", isDirectory: false, isFile: true }]);
    render(<WorkspaceExplorer rootPath={"C:\\work"} initialFilePath="C:/work/images/map.png" maximized={false} onToggleMaximize={() => {}} onClose={() => {}}
      readDirectory={readDirectory} readFile={async () => "AA=="} watchPath={async () => () => {}} />);
    const row = await screen.findByRole("button", { name: "map.png" });
    expect(row.getAttribute("aria-current")).toBe("page");
    expect(row.classList.contains("current-file")).toBe(true);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" }));
  });
  it("targets the right-clicked file and dismisses the menu without closing the explorer", async () => {
    const onClose = vi.fn();
    const onAddToConversation = vi.fn();
    const onRevealPath = vi.fn(async () => { throw new Error("文件已移动"); });
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const view = render(<WorkspaceExplorer rootPath={"C:\\work"} maximized={false} onToggleMaximize={() => {}} onClose={onClose}
      readDirectory={async () => [{ fileName: "audio.m4s", isDirectory: false, isFile: true }]}
      readFile={async () => "AA=="} watchPath={async () => () => {}}
      onAddToConversation={onAddToConversation} onRevealPath={onRevealPath} />);
    const row = await screen.findByRole("button", { name: "audio.m4s" });
    fireEvent.contextMenu(row, { clientX: 400, clientY: 300 });
    await screen.findByText("二进制文件");
    expect(screen.queryByRole("menuitem", { name: "在 CS 中预览" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(row);
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    fireEvent.click(screen.getByRole("menuitem", { name: "复制相对路径" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("audio.m4s"));
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByRole("menuitem", { name: "添加到当前对话" }));
    expect(onAddToConversation).toHaveBeenCalledWith("C:\\work\\audio.m4s");
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByRole("menuitem", { name: "在资源管理器中显示" }));
    await screen.findByRole("alert");
    expect(onRevealPath).toHaveBeenCalledWith("C:\\work\\audio.m4s", false);
    fireEvent.contextMenu(row);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    view.unmount();
    vi.unstubAllGlobals();
  });
  it("uses one persistent inspector maximize toggle", async () => {
    let maximized = false;
    const onToggleMaximize = vi.fn(() => { maximized = !maximized; });
    render(
      <WorkspaceExplorer
        rootPath="C:\\work"
        maximized={maximized}
        onToggleMaximize={onToggleMaximize}
        onClose={() => undefined}
        readDirectory={vi.fn(async () => [])}
        readFile={vi.fn(async () => "")}
        watchPath={vi.fn(async () => vi.fn())}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "扩大右侧功能区" }));
    expect(onToggleMaximize).toHaveBeenCalledTimes(1);
  });

  it("keeps the close action available after the inspector is maximized", () => {
    const onClose = vi.fn();
    render(
      <WorkspaceExplorer
        rootPath="C:\\work"
        maximized
        onToggleMaximize={() => undefined}
        onClose={onClose}
        readDirectory={vi.fn(async () => [])}
        readFile={vi.fn(async () => "")}
        watchPath={vi.fn(async () => vi.fn())}
      />,
    );

    expect(screen.getByRole("button", { name: "恢复右侧功能区宽度" })).toBeTruthy();
    const closeButtons = screen.getAllByRole("button", { name: "关闭文件浏览器" });
    const closeButton = closeButtons[closeButtons.length - 1];
    expect(closeButton?.getAttribute("aria-label")).toBe("关闭文件浏览器");
    if (closeButton) fireEvent.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("watches expanded folders, refreshes changed files, and releases watches", async () => {
    const rootPath = "C:\\work";
    const srcPath = "C:\\work\\src";
    const filePath = "C:\\work\\README.md";
    const rootEntries: FsReadDirectoryEntry[] = [
      { fileName: "src", isDirectory: true, isFile: false },
      { fileName: "README.md", isDirectory: false, isFile: true },
    ];
    const readDirectory = vi.fn(async (path: string) => path === rootPath ? [...rootEntries] : []);
    const readFile = vi.fn(async () => "aGVsbG8=");
    const callbacks = new Map<string, (paths: string[]) => void>();
    const disposers = new Map<string, ReturnType<typeof vi.fn>>();
    const watchPath = vi.fn(async (path: string, onChanged: (paths: string[]) => void) => {
      const dispose = vi.fn<DisposeWorkspaceWatch>();
      callbacks.set(path, onChanged);
      disposers.set(path, dispose);
      return dispose;
    });
    const view = render(
      <WorkspaceExplorer
        rootPath={rootPath}
        maximized={false}
        onToggleMaximize={() => undefined}
        onClose={() => undefined}
        readDirectory={readDirectory}
        readFile={readFile}
        watchPath={watchPath}
      />,
    );

    await waitFor(() => expect(watchPath).toHaveBeenCalledWith(rootPath, expect.any(Function)));
    fireEvent.click(await screen.findByRole("button", { name: /src/ }));
    await waitFor(() => expect(watchPath).toHaveBeenCalledWith(srcPath, expect.any(Function)));
    expect(watchPath.mock.calls.filter(([path]) => path === rootPath)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /src/ }));
    await waitFor(() => expect(disposers.get(srcPath)).toHaveBeenCalledOnce());
    readDirectory.mockResolvedValueOnce([{ fileName: "new.txt", isFile: true, isDirectory: false }]);
    fireEvent.click(screen.getByRole("button", { name: /src/ }));
    expect(await screen.findByText("new.txt")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /README\.md/ }));
    await waitFor(() => expect(readFile).toHaveBeenCalledTimes(1));
    callbacks.get(rootPath)?.([filePath]);
    await waitFor(() => expect(readDirectory.mock.calls.filter(([path]) => path === rootPath)).toHaveLength(2));
    await waitFor(() => expect(readFile).toHaveBeenCalledTimes(2));

    view.unmount();
    await waitFor(() => {
      expect(disposers.get(rootPath)).toHaveBeenCalled();
      expect(disposers.get(srcPath)).toHaveBeenCalled();
    });
  });
});
