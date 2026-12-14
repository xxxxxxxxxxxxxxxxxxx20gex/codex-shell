// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionModeSelector } from "./PermissionModeSelector";

afterEach(cleanup);

async function renderSelector(value: "read" | "workspace" | "full" = "workspace", denied = "") {
  const onChange = vi.fn();
  const onReviewerChange = vi.fn();
  render(
    <PermissionModeSelector
      loadProfiles={async () => [":read-only", ":workspace", ":danger-full-access"].map(id => ({ id, allowed: id !== denied, description: null }))}
      onError={vi.fn()}
      value={value}
      reviewer="user"
      onChange={onChange}
      onReviewerChange={onReviewerChange}
    />,
  );
  await act(async () => { fireEvent.click(screen.getByRole("button")); });
  return { onChange, onReviewerChange };
}

describe("PermissionModeSelector", () => {
  it("shows the three native sandbox access levels", async () => {
    await renderSelector();

    expect(screen.getByRole("menuitemradio", { name: /只读/ })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: /工作区写入/ })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: /完全访问/ })).toBeTruthy();
    expect(screen.queryByText("请求批准")).toBeNull();
    expect(screen.queryByText("替我审批")).toBeNull();
  });

  it("skips profiles denied by Core for pointer and keyboard selection", async () => {
    const { onChange } = await renderSelector("workspace", ":danger-full-access");
    fireEvent.click(screen.getByRole("menuitemradio", { name: /完全访问/ }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitemcheckbox"));
  });

  it("selects a sandbox level independently", async () => {
    const { onChange } = await renderSelector();

    fireEvent.click(screen.getByRole("menuitemradio", { name: /只读/ }));
    expect(onChange).toHaveBeenCalledWith("read");
  });

  it("focuses the current mode and supports arrow navigation and focus return", async () => {
    const { onChange } = await renderSelector();
    const trigger = screen.getByRole("button", { name: /工作区写入/ });
    const menu = screen.getByRole("menu");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: /工作区写入/ }));

    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(screen.getAllByRole("menuitemradio")[0]);
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(screen.getByRole("menuitemcheckbox", { name: /自动风险审查/ }));

    fireEvent.click(screen.getByRole("menuitemradio", { name: /只读/ }));
    expect(onChange).toHaveBeenCalledWith("read");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("offers automatic review only when approvals can occur", async () => {
    const { onReviewerChange } = await renderSelector();

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /自动风险审查/ }));
    expect(onReviewerChange).toHaveBeenCalledWith("auto_review");

    cleanup();
    await renderSelector("full");
    expect(screen.queryByRole("menuitemcheckbox", { name: /自动风险审查/ })).toBeNull();
  });
});
