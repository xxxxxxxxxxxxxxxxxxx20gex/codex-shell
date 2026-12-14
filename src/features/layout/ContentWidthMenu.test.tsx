// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ContentWidthMenu } from "./ContentWidthMenu";

afterEach(cleanup);

it("focuses the saved choice and avoids writing it again", () => {
  const onChange = vi.fn();
  render(<ContentWidthMenu value="wide" busy={false} onChange={onChange} />);
  const trigger = screen.getByRole("button", { name: "预览宽度：宽屏" });
  fireEvent.click(trigger);
  const current = screen.getByRole("menuitemradio", { name: "宽屏", checked: true });
  expect(document.activeElement).toBe(current);
  fireEvent.click(current);
  expect(document.activeElement).toBe(trigger);
  expect(onChange).not.toHaveBeenCalled();
});

it("retains the committed width on failure and permits retry", async () => {
  const onChange = vi.fn(async () => undefined).mockRejectedValueOnce("写入失败");
  render(<ContentWidthMenu value="standard" busy={false} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button"));
  const full = screen.getByRole("menuitemradio", { name: "铺满" });
  fireEvent.click(full);
  expect((await screen.findByRole("alert")).textContent).toContain("写入失败");
  expect(screen.getByRole("menuitemradio", { name: "标准", checked: true })).toBeTruthy();
  fireEvent.click(full);
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(onChange).toHaveBeenNthCalledWith(2, "full");
});

it("blocks a second change while a save is pending", () => {
  const onChange = vi.fn();
  const view = render(<ContentWidthMenu value="standard" busy={false} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button"));
  view.rerender(<ContentWidthMenu value="standard" busy onChange={onChange} />);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "宽屏" }));
  expect(onChange).not.toHaveBeenCalled();
});
