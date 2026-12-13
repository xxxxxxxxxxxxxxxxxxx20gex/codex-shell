// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceDogs } from "./WorkspaceDogs";
import { poseAt } from "./dogFrames";
import { createDogDeck } from "./workspaceDogActions";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("WorkspaceDogs", () => {
  it("draws independent paw, ear and head poses with a neutral resting frame", () => {
    expect(poseAt("hop", .5).ear).toBeGreaterThan(0);
    expect(poseAt("send", .35).paw).toBeGreaterThan(1);
    expect(poseAt("doze", .5).eyes).toBe(true);
    expect(poseAt("doze", .5).head).toBeGreaterThan(5);
    expect(poseAt("dance", 0).step).toBe(0);
  });

  it("uses one high resolution canvas for both pets", () => {
    const { container } = render(<WorkspaceDogs />);
    expect(container.querySelector("canvas")?.width).toBe(486);
    expect(container.querySelectorAll("img, svg")).toHaveLength(0);
  });

  it("greets one dog at a time and returns to idle", () => {
    vi.useFakeTimers();
    render(<WorkspaceDogs />);
    const [beige, white] = screen.getAllByRole("button");
    fireEvent.click(beige);
    expect(beige.dataset.greeting).toBe("true");
    act(() => vi.advanceTimersByTime(200));
    fireEvent.click(beige);
    expect(vi.getTimerCount()).toBe(1);
    fireEvent.click(white);
    expect(beige.dataset.greeting).toBeUndefined();
    expect(white.dataset.greeting).toBe("true");
    act(() => vi.advanceTimersByTime(1900));
    expect(white.dataset.greeting).toBeUndefined();
  });

  it("pairs a greeting with a nod and the next send with a catch", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { container } = render(<WorkspaceDogs />);
    const [beige, white] = screen.getAllByRole("button");
    const motions = () => Array.from(container.querySelectorAll("button"), el => el.getAttribute("data-motion"));
    fireEvent.click(beige);
    expect(motions()).toEqual(["hop", "nod"]);
    fireEvent.click(white);
    expect(motions()).toEqual(["catch", "send"]);
  });

  it("draws every added scene without repeats in a round", () => {
    const draw = createDogDeck();
    const scenes = Array.from({ length: 12 }, (_, i) => draw(i % 2).motion);
    expect(new Set(scenes.slice(0, 6)).size).toBe(6);
    for (let i = 1; i < scenes.length; i++) expect(scenes[i]).not.toBe(scenes[i - 1]);
    expect(scenes).toContain("send");
    expect(scenes).toContain("cuddle");
    expect(scenes).toContain("puzzle");
    expect(scenes).toContain("dance");
    expect(scenes).toContain("doze");
  });

  it("cancels a held pet without greeting on release and accepts the next press", () => {
    const { container } = render(<WorkspaceDogs />);
    const dog = screen.getAllByRole("button")[0];
    fireEvent.pointerDown(dog, { button: 0, isPrimary: true });
    expect(container.querySelector("[data-pet]")).toBeTruthy();
    fireEvent.keyDown(dog, { key: "Escape" });
    fireEvent.pointerUp(dog, { isPrimary: true });
    fireEvent.click(dog);
    expect(container.querySelector("[data-pet], [data-motion]")).toBeNull();
    fireEvent.pointerDown(dog, { button: 0, isPrimary: true });
    fireEvent.pointerUp(dog, { isPrimary: true });
    fireEvent.click(dog);
    expect(dog.dataset.greeting).toBe("true");
    fireEvent(window, new Event("blur"));
    expect(dog.dataset.greeting).toBeUndefined();
  });

  it("cancels greeting on Escape and releases timers on unmount", () => {
    vi.useFakeTimers();
    const { unmount } = render(<WorkspaceDogs />);
    const dog = screen.getAllByRole("button")[0];
    fireEvent.click(dog);
    fireEvent.keyDown(dog, { key: "Escape" });
    expect(dog.dataset.greeting).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.keyDown(dog, { key: "Enter" });
    fireEvent.click(dog);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pauses when hidden and cleans up its visibility listener", () => {
    const remove = vi.spyOn(document, "removeEventListener");
    const { container, unmount } = render(<WorkspaceDogs />);
    fireEvent.click(screen.getAllByRole("button")[0]);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(container.firstElementChild?.getAttribute("data-paused")).toBe("true");
    expect(screen.getAllByRole("button")[0].dataset.greeting).toBeUndefined();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    expect(container.firstElementChild?.hasAttribute("data-paused")).toBe(false);
    unmount();
    expect(remove).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });

  it("ignores secondary presses and resets on pointer cancellation", () => {
    const { container } = render(<WorkspaceDogs />);
    const root = container.firstElementChild as HTMLDivElement;
    const dog = screen.getAllByRole("button")[0];
    fireEvent.pointerDown(dog, { button: 2, isPrimary: true });
    expect(dog.dataset.pet).toBeUndefined();
    fireEvent.pointerDown(dog, { button: 0, isPrimary: true });
    expect(dog.dataset.pet).toBe("true");
    fireEvent.pointerCancel(root);
    expect(dog.dataset.pet).toBeUndefined();
  });

  it("restarts a repeated greeting with a single fresh timeout", () => {
    vi.useFakeTimers();
    const { container } = render(<WorkspaceDogs />);
    const dog = screen.getAllByRole("button")[0];
    fireEvent.click(dog);
    const firstPose = dog.dataset.motion;
    act(() => vi.advanceTimersByTime(600));
    fireEvent.click(dog);
    expect(dog.dataset.motion).not.toBe(firstPose);
    expect(container.querySelectorAll("canvas")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(600));
    expect(dog.dataset.greeting).toBe("true");
    act(() => vi.advanceTimersByTime(1300));
    expect(dog.dataset.greeting).toBeUndefined();
  });
});
