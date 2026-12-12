// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceDogs } from "./WorkspaceDogs";
import { workspaceDogPaths } from "./workspaceDogPaths";
import { createDogDeck } from "./workspaceDogActions";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("WorkspaceDogs", () => {
  it("preserves all approved ink, eye and collar paths during fill cleanup", async () => {
    const ink = workspaceDogPaths.map(paths => paths.filter(path => !["#E7D5B1", "#F9F6EF"].includes(path.fill)));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(ink)));
    expect(Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""))
      .toBe("e0bdafdf2a541807b4b4328529c593b506439cbd09c36dbe3576179a3dc06091");
  });

  it("preserves the approved vector silhouettes and independent eyes", () => {
    const { container } = render(<WorkspaceDogs />);
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 820 610");
    expect(container.querySelectorAll("path")).toHaveLength(22);
    expect(container.querySelectorAll(".dog-eye")).toHaveLength(4);
    expect(container.querySelectorAll("img, image, animateTransform")).toHaveLength(0);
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
    const motions = () => Array.from(container.querySelectorAll(".dog-pose"), el => el.getAttribute("data-motion"));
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
    expect(container.querySelector(".dog-heart")).toBeTruthy();
    fireEvent.keyDown(dog, { key: "Escape" });
    fireEvent.pointerUp(dog, { isPrimary: true });
    fireEvent.click(dog);
    expect(container.querySelector("[data-pet], .dog-heart, [data-motion]")).toBeNull();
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

  it("ignores touch tracking and resets on pointer cancellation", () => {
    const { container } = render(<WorkspaceDogs />);
    const root = container.firstElementChild as HTMLDivElement;
    vi.spyOn(root, "getBoundingClientRect").mockReturnValue({ left: 0, width: 162 } as DOMRect);
    fireEvent.pointerMove(root, { pointerType: "touch", clientX: 160 });
    expect(root.style.getPropertyValue("--dog-look")).toBe("");
    fireEvent.pointerMove(root, { pointerType: "mouse", clientX: 999 });
    expect(root.style.getPropertyValue("--dog-look")).toBe("4deg");
    fireEvent.pointerCancel(root);
    expect(root.style.getPropertyValue("--dog-look")).toBe("0deg");
  });

  it("restarts a repeated greeting with a single fresh timeout", () => {
    vi.useFakeTimers();
    const { container } = render(<WorkspaceDogs />);
    const dog = screen.getAllByRole("button")[0];
    fireEvent.click(dog);
    const firstPose = container.querySelector(".dog-pose");
    act(() => vi.advanceTimersByTime(600));
    fireEvent.click(dog);
    expect(container.querySelector(".dog-pose")).not.toBe(firstPose);
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(600));
    expect(dog.dataset.greeting).toBe("true");
    act(() => vi.advanceTimersByTime(1300));
    expect(dog.dataset.greeting).toBeUndefined();
  });
});
