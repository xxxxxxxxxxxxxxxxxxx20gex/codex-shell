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
  it("keeps stop mounted while a draft appears and clears, and only interrupts on explicit click", () => {
    const props = { canSteer: true, running: true, executing: true, onInterrupt: vi.fn(), onQueue: vi.fn(), onSteer: vi.fn() };
    const { rerender } = render(<SendModeControl {...props} hasDraft={false} />);
    const stop = screen.getByRole("button", { name: "停止任务" });
    expect(stop.querySelector(".task-orbit")).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    rerender(<SendModeControl {...props} hasDraft />);
    fireEvent.click(screen.getByRole("button", { name: "排队发送" }));
    expect(props.onQueue).toHaveBeenCalledOnce();
    expect(props.onInterrupt).not.toHaveBeenCalled();
    rerender(<SendModeControl {...props} hasDraft={false} executing={false} />);
    expect(screen.getByRole("button")).toBe(stop);
    expect(stop.querySelector(".task-orbit")).toBeNull();
    fireEvent.click(stop);
    expect(props.onInterrupt).toHaveBeenCalledOnce();
    rerender(<SendModeControl {...props} hasDraft={false} running={false} executing={false} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "发送任务" }).disabled).toBe(true);
    rerender(<SendModeControl {...props} hasDraft running={false} executing={false} />);
    fireEvent.click(screen.getByRole("button", { name: "发送任务" }));
    expect(props.onQueue).toHaveBeenCalledTimes(2);
  });

  it("shows shortcuts and dispatches the selected running-turn action", () => {
    const onQueue = vi.fn();
    const onSteer = vi.fn();
    render(<SendModeControl canSteer hasDraft running executing onQueue={onQueue} onSteer={onSteer} />);
    fireEvent.mouseEnter(screen.getByRole("button", { name: "排队发送" }));
    expect(screen.getByText("Enter", { selector: "kbd" })).toBeTruthy();
    expect(screen.getByText("Ctrl + Shift + Enter", { selector: "kbd" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /立即引导/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSteer).toHaveBeenCalledOnce();
    expect(onQueue).not.toHaveBeenCalled();
  });

  it("disables Steer when the active Turn cannot be guided", () => {
    render(<SendModeControl canSteer={false} hasDraft running executing={false} onQueue={vi.fn()} onSteer={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "停止任务" }).disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("button", { name: "排队发送" }), { key: "ArrowUp" });
    expect(screen.getByRole<HTMLButtonElement>("menuitem", { name: /立即引导/ }).disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /排队发送/ }));
    expect(screen.getByText("当前阶段不可引导")).toBeTruthy();
  });

  it("navigates without sending, restores focus on Escape and dismisses on outside clicks", () => {
    const onQueue = vi.fn(), onSteer = vi.fn();
    render(<SendModeControl canSteer hasDraft running executing onQueue={onQueue} onSteer={onSteer} />);
    const trigger = screen.getByRole("button", { name: "排队发送" });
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
