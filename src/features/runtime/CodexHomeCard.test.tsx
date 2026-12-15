// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodexHomeCard } from "./CodexHomeCard";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(cleanup);

describe("CodexHomeCard", () => {
  it("waits for the offline source path before offering migration", async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ path: "C:/old", defaultPath: "C:/old", conversations: 0, attachments: 0, other: 0 });
    vi.mocked(open).mockResolvedValueOnce("D:/new");
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    const choose = screen.getByText<HTMLButtonElement>("更改位置");
    expect(choose.disabled).toBe(true);
    await screen.findByText("C:/old");
    fireEvent.click(choose);
    expect((await screen.findByRole<HTMLInputElement>("radio", { name: /迁移现有数据/ })).checked).toBe(true);
  });

  it("allows an explicit switch without copying when the current path is unreadable", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error("不可读"));
    vi.mocked(open).mockResolvedValueOnce("D:/new");
    render(<CodexHomeCard path="" disabled={false} onChangeHome={vi.fn()} />);
    fireEvent.click(await screen.findByText("仅切换目录"));
    await screen.findByText("确认切换");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("shows the active isolated directory and both configuration actions", () => {
    const markup = renderToStaticMarkup(
      <CodexHomeCard path="C:\Users\example\.codex-shell" disabled={false} onChangeHome={async () => undefined} />,
    );

    expect(markup).toContain("C:\\Users\\example\\.codex-shell");
    expect(markup).toContain("更改位置");
    expect(markup).toContain("打开目录");
    expect(markup).toContain("恢复默认");
    expect(markup).toContain("数据存储");
  });

  it("disables directory switching while a conversation is running", () => {
    const markup = renderToStaticMarkup(
      <CodexHomeCard path="C:\Users\example\.codex-shell" disabled onChangeHome={async () => undefined} />,
    );

    expect(markup.match(/disabled=""/g)).toHaveLength(2);
    expect(markup).toContain("请等待任务完成后再切换目录");
  });
});
