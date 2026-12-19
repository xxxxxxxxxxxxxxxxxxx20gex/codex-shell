// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodexHomeCard } from "./CodexHomeCard";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(cleanup);

describe("CodexHomeCard", () => {
  const migrated = { path: "D:/Xizhou", defaultPath: "C:/old", canClean: true, conversations: 0, attachments: 0, other: 0 };
  const preview = { source: "C:/old", files: 2, bytes: 2048, skipped: 1, failed: 0, more: false, confirmation: "snapshot" };

  it("keeps the backup unless a separate preview is explicitly confirmed", async () => {
    vi.mocked(invoke).mockClear().mockResolvedValueOnce(migrated).mockResolvedValueOnce(preview)
      .mockResolvedValueOnce(preview).mockResolvedValueOnce({ ...preview, confirmation: null });
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    const clean = await screen.findByRole("button", { name: "清理原目录" });
    expect(invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(clean);
    await screen.findByText(/可清理 2 个重复文件/);
    expect(invoke).toHaveBeenLastCalledWith("cleanup_storage", { expected: migrated.path, confirmation: null });
    fireEvent.click(screen.getByText("保留备份"));
    expect(invoke).toHaveBeenCalledTimes(2);
    fireEvent.click(clean);
    fireEvent.click(await screen.findByRole("button", { name: "永久清理" }));
    await screen.findByText(/已清理 2 个文件/);
    expect(invoke).toHaveBeenLastCalledWith("cleanup_storage", { expected: migrated.path, confirmation: preview.confirmation });
    expect(screen.queryByText("永久清理")).toBeNull();
  });

  it("requires a fresh preview after a failed recheck and handles no duplicates", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(migrated).mockResolvedValueOnce(preview)
      .mockRejectedValueOnce(new Error("文件已变化")).mockResolvedValueOnce({ ...preview, files: 0, confirmation: null });
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    const clean = await screen.findByRole("button", { name: "清理原目录" });
    fireEvent.click(clean);
    fireEvent.click(await screen.findByRole("button", { name: "永久清理" }));
    await screen.findByText("文件已变化");
    expect(screen.queryByText("永久清理")).toBeNull();
    fireEvent.click(screen.getByText("关闭"));
    fireEvent.click(clean);
    await screen.findByText("没有可清理的重复文件。");
    expect(screen.queryByText("永久清理")).toBeNull();
  });

  it("distinguishes skipped files, remaining batches and partial deletion failures", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(migrated).mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({ ...preview, files: 1, bytes: 1024, more: true, failed: 1, confirmation: null });
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "清理原目录" }));
    fireEvent.click(await screen.findByRole("button", { name: "永久清理" }));
    await screen.findByText(/已清理 1 个文件/);
    expect(screen.getByRole("alert").textContent).toContain("1 个文件删除失败");
    expect(screen.getByText(/已跳过 1 个/)).toBeTruthy();
    expect(screen.getByText(/可再次检查/)).toBeTruthy();
  });

  it("waits for the offline source path before offering migration", async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ path: "C:/old", defaultPath: "C:/old", conversations: 0, attachments: 0, other: 0 });
    vi.mocked(open).mockResolvedValueOnce("D:/new");
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    const choose = screen.getByText<HTMLButtonElement>("更改位置");
    expect(choose.disabled).toBe(true);
    await screen.findByText("C:/old");
    expect(screen.queryByRole("button", { name: "恢复默认" })).toBeNull();
    expect(screen.queryByRole("button", { name: "清理原目录" })).toBeNull();
    fireEvent.click(choose);
    expect((await screen.findByRole<HTMLInputElement>("radio", { name: /迁移现有数据/ })).checked).toBe(true);
  });

  it("allows an explicit switch without copying when the current path is unreadable", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error("不可读"));
    vi.mocked(open).mockResolvedValueOnce("D:/new");
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    fireEvent.click(await screen.findByText("仅切换目录"));
    expect(screen.getByText<HTMLButtonElement>("恢复默认").disabled).toBe(false);
    await screen.findByText("确认切换");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it.each([true, false])("keeps directory actions stable until usage resolves (busy: %s)", async (disabled) => {
    vi.mocked(invoke).mockResolvedValueOnce(migrated);
    render(<CodexHomeCard path={migrated.path} disabled={disabled} onChangeHome={vi.fn()} />);
    const choose = screen.getByText<HTMLButtonElement>("更改位置");
    expect(screen.getByText(migrated.path)).toBeTruthy();
    expect(screen.getByText("正在统计…")).toBeTruthy();
    expect(screen.queryByText("恢复默认")).toBeNull();
    expect(choose.disabled).toBe(disabled);
    const reset = await screen.findByRole<HTMLButtonElement>("button", { name: "恢复默认" });
    expect(reset.disabled).toBe(disabled);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "清理原目录" }).disabled).toBe(disabled);
    expect(screen.getByText<HTMLButtonElement>("打开目录").disabled).toBe(false);
    expect(screen.getByText("更改位置")).toBe(choose);
    expect(!!screen.queryByText(/请等待任务完成后再切换目录/)).toBe(disabled);
  });
});
