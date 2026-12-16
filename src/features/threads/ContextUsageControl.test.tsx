// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ContextUsageControl } from "./ContextUsageControl";

afterEach(cleanup);

it("keeps unknown usage focusable and guards compression during a turn and a pending request", async () => {
  let finish!: () => void;
  const onCompact = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const { rerender } = render(<ContextUsageControl usage={null} running onCompact={onCompact} />);
  const button = screen.getByRole("button", { name: /模型未上报上下文窗口/ });
  expect(button.textContent).not.toContain("0%");
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(onCompact).not.toHaveBeenCalled();
  rerender(<ContextUsageControl usage={null} running={false} onCompact={onCompact} />);
  fireEvent.click(button);
  fireEvent.click(button);
  expect(onCompact).toHaveBeenCalledOnce();
  finish();
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("false"));
});
