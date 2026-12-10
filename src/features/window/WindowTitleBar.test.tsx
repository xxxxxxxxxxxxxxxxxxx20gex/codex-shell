// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WindowTitleBar } from "./WindowTitleBar";
import productMarkUrl from "../../../assets/branding/cs-app-icon.svg";
import productMarkSource from "../../../assets/branding/cs-app-icon.svg?raw";
import bundleConfigSource from "../../../src-tauri/tauri.conf.json?raw";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  isMaximized: vi.fn().mockResolvedValue(true),
  onResized: vi.fn().mockResolvedValue(() => {}),
  minimize: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => mocks }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("uses monitor-aware restore for both the window button and title-bar double-click", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const { container } = render(<WindowTitleBar />);
  const restore = await screen.findByRole("button", { name: "还原窗口" });
  fireEvent.click(restore);
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("toggle_window_maximized"));
  fireEvent.doubleClick(container.querySelector("header")!);
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
  fireEvent.doubleClick(restore);
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
});

it("uses the shared CS product mark", () => {
  const { container } = render(<WindowTitleBar />);
  const mark = container.querySelector<HTMLImageElement>(".window-title-mark");
  expect(mark?.getAttribute("src")).toBe(productMarkUrl);
  expect(mark?.getAttribute("aria-hidden")).toBe("true");
});

it("keeps the approved mist-blue mark as self-contained vector artwork", () => {
  const svg = new DOMParser().parseFromString(productMarkSource, "image/svg+xml");
  expect(svg.querySelector("parsererror")).toBeNull();
  expect(svg.documentElement.getAttribute("viewBox")).toBe("0 0 256 256");
  expect(svg.querySelector("rect")?.getAttribute("fill")).toBe("#DCE9FA");
  expect(svg.querySelector("path")?.getAttribute("fill")).toBe("#28548C");
  expect(svg.querySelector("path")?.getAttribute("d")?.match(/M/g)).toHaveLength(2);
  expect(svg.querySelector("image, script, foreignObject, [href]")).toBeNull();
});

it("keeps minimize and close actions on the frameless shell", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  render(<WindowTitleBar />);
  fireEvent.click(screen.getByRole("button", { name: "最小化窗口" }));
  fireEvent.click(screen.getByRole("button", { name: "关闭窗口" }));
  await waitFor(() => {
    expect(mocks.minimize).toHaveBeenCalledOnce();
    expect(mocks.close).toHaveBeenCalledOnce();
  });
});

it("uses the same native icon for the app, installer and uninstaller", () => {
  const { bundle } = JSON.parse(bundleConfigSource);
  expect(bundle.windows.nsis.installerIcon).toBe("icons/icon.ico");
  expect(bundle.windows.nsis.uninstallerIcon).toBe(bundle.windows.nsis.installerIcon);
  expect(bundle.icon).toContain(bundle.windows.nsis.installerIcon);
});
