// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewPanel } from "./ReviewPanel";

afterEach(cleanup);

describe("ReviewPanel", () => {
  it("offers only the native review target selector", () => {
    render(
      <ReviewPanel startReview={vi.fn()} onStarted={vi.fn()} onClose={vi.fn()} />,
    );

    expect(screen.getByText("当前未提交修改")).toBeTruthy();
    expect(screen.getByText("相对基础分支")).toBeTruthy();
    expect(screen.getByText("指定 Commit")).toBeTruthy();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
  });

  it("builds a custom review request for the current thread", async () => {
    const startReview = vi.fn(async () => true);
    const onStarted = vi.fn();
    render(<ReviewPanel startReview={startReview} onStarted={onStarted} onClose={vi.fn()} />);

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "custom" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "focus on lifecycle" } });
    fireEvent.click(screen.getByRole("button", { name: "开始审查" }));

    await waitFor(() => expect(startReview).toHaveBeenCalledWith(
      { type: "custom", instructions: "focus on lifecycle" },
    ));
    expect(onStarted).toHaveBeenCalledOnce();
  });
});
