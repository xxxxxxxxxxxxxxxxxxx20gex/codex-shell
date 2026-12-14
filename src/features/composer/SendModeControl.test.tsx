// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { composerSubmitAction, SendModeControl } from "./SendModeControl";

afterEach(cleanup);

function keyEvent(overrides: Partial<Parameters<typeof composerSubmitAction>[0]> = {}) {
  return {
    key: "Enter",
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    ...overrides,
  };
}

describe("composerSubmitAction", () => {
  it("keeps Enter for Queue and Shift+Enter for a newline", () => {
    expect(composerSubmitAction(keyEvent(), true)).toBe("queue");
    expect(composerSubmitAction(keyEvent({ shiftKey: true }), true)).toBeNull();
  });

  it("reserves Ctrl/Cmd+Shift+Enter for Steer", () => {
    const shortcut = keyEvent({ ctrlKey: true, shiftKey: true });
    expect(composerSubmitAction(shortcut, true)).toBe("steer");
    expect(composerSubmitAction(shortcut, false)).toBe("steerUnavailable");
    expect(composerSubmitAction(keyEvent({ metaKey: true, shiftKey: true }), true)).toBe("steer");
  });
});

describe("SendModeControl", () => {
  it("shows shortcuts and dispatches the selected running-turn action", () => {
    const onQueue = vi.fn();
    const onSteer = vi.fn();
    render(<SendModeControl canSteer hasDraft running onQueue={onQueue} onSteer={onSteer} />);
    fireEvent.mouseEnter(screen.getByRole("button"));
    expect(screen.getByText("Enter", { selector: "kbd" })).toBeTruthy();
    expect(screen.getByText("Ctrl + Shift + Enter", { selector: "kbd" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /立即引导/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSteer).toHaveBeenCalledOnce();
    expect(onQueue).not.toHaveBeenCalled();
  });

  it("disables Steer when the active Turn cannot be guided", () => {
    render(<SendModeControl canSteer={false} hasDraft running onQueue={vi.fn()} onSteer={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole("button"), { key: "ArrowUp" });
    expect(screen.getByRole<HTMLButtonElement>("menuitem", { name: /立即引导/ }).disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /排队发送/ }));
    expect(screen.getByText("当前阶段不可引导")).toBeTruthy();
  });

  it("navigates without sending, restores focus on Escape and dismisses on outside clicks", () => {
    const onQueue = vi.fn(), onSteer = vi.fn();
    render(<SendModeControl canSteer hasDraft running onQueue={onQueue} onSteer={onSteer} />);
    const trigger = screen.getByRole("button");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /排队发送/ }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /立即引导/ }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSteer).not.toHaveBeenCalled();
    expect(onQueue).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    expect(onQueue).toHaveBeenCalledOnce();
  });
});
