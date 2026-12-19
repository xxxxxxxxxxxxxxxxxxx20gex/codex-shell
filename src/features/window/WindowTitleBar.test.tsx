// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WindowTitleBar } from "./WindowTitleBar";
import { ContentWidthMenu } from "../layout/ContentWidthMenu";
import productMarkUrl from "../../../assets/branding/xizhou-app-icon.svg";
import productMarkSource from "../../../assets/branding/xizhou-app-icon.svg?raw";
import indexSource from "../../../index.html?raw";
import bundleConfigSource from "../../../src-tauri/tauri.conf.json?raw";
import installerSource from "../../../src-tauri/installer/installer.nsi?raw";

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
  const { container } = render(<WindowTitleBar><ContentWidthMenu value="wide" busy={false} onChange={vi.fn()} /></WindowTitleBar>);
  const restore = await screen.findByRole("button", { name: "还原窗口" });
  fireEvent.click(restore);
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("toggle_window_maximized"));
  fireEvent.doubleClick(container.querySelector(".window-title[data-tauri-drag-region]")!);
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
  fireEvent.doubleClick(restore);
  const width = screen.getByRole("button", { name: "预览宽度：宽屏" });
  expect(width.closest("[data-tauri-drag-region], .window-controls")).toBeNull();
  fireEvent.doubleClick(width);
  fireEvent.click(width);
  const option = screen.getByRole("menuitemradio", { name: "标准" });
  expect(option.closest("[data-tauri-drag-region]")).toBeNull();
  fireEvent.doubleClick(option);
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
});

it("uses the same xizhou product mark in the title bar and browser tab", () => {
  const page = new DOMParser().parseFromString(indexSource, "text/html");
  const icons = page.querySelectorAll('link[rel="icon"]');
  expect(icons).toHaveLength(1);
  expect(icons[0].getAttribute("href")).toBe("/assets/branding/xizhou-app-icon.svg");
  const { container } = render(<WindowTitleBar />);
  const mark = container.querySelector<HTMLImageElement>(".window-title-mark");
  expect(mark?.getAttribute("src")).toBe(productMarkUrl);
  expect(mark?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.getByText("栖舟")).toBeTruthy();
});

it("keeps the abstract xizhou mark transparent and self-contained", () => {
  const svg = new DOMParser().parseFromString(productMarkSource, "image/svg+xml");
  expect(svg.querySelector("parsererror")).toBeNull();
  expect(svg.documentElement.getAttribute("viewBox")).toBe("0 0 256 256");
  expect(svg.querySelector("rect, circle, [stroke], [style]")).toBeNull();
  const fills = [...svg.querySelectorAll("path")].map(shape => shape.getAttribute("fill"));
  expect(fills).toHaveLength(4);
  const palette = [...svg.querySelectorAll("linearGradient")].map(gradient => `url(#${gradient.id})`);
  expect(new Set(fills)).toEqual(new Set(palette));
  expect(svg.querySelector("image, script, foreignObject, [href]")).toBeNull();
});

it("keeps minimize and close actions on the frameless shell", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  render(<WindowTitleBar />);
  fireEvent.click(screen.getByRole("button", { name: "最小化窗口" }));
  const close = screen.getByRole("button", { name: "收起到后台，按住 Shift 点击退出栖舟" });
  expect(close.title).toContain("收起到后台");
  fireEvent.click(close);
  expect(mocks.invoke).not.toHaveBeenCalled();
  fireEvent.click(close, { shiftKey: true });
  expect(mocks.invoke).toHaveBeenCalledWith("quit_application");
  await waitFor(() => {
    expect(mocks.minimize).toHaveBeenCalledOnce();
    expect(mocks.close).toHaveBeenCalledOnce();
  });
});

it("uses the same native icon for the app, installer and uninstaller", () => {
  const { bundle, productName, mainBinaryName, identifier, app } = JSON.parse(bundleConfigSource);
  expect(app.windows[0].title).toBe("栖舟");
  expect(productName).toBe("栖舟");
  expect(mainBinaryName).toBe("xizhou");
  expect(identifier).toBe("com.codexshell.desktop");
  expect(bundle.windows.nsis.installerIcon).toBe("icons/icon.ico");
  expect(bundle.windows.nsis.uninstallerIcon).toBe(bundle.windows.nsis.installerIcon);
  expect(bundle.icon).toContain(bundle.windows.nsis.installerIcon);
  expect(bundle.publisher).toBe("栖舟");
  expect(bundle.windows.nsis.template).toBe("installer/installer.nsi");
  expect(bundle.windows.nsis.installerHooks).toBe("installer/brand-migration.nsh");
  expect(installerSource).toContain('!define UNINSTKEY "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\codex-shell"');
  expect(installerSource).toContain('!define MANUPRODUCTKEY "Software\\codexshell\\codex-shell"');
  expect(installerSource).toContain('!define PRODUCTNAME "{{product_name}}"');
  expect(installerSource).toContain('StrCpy $INSTDIR "$LOCALAPPDATA\\${MAINBINARYNAME}"');
  expect(installerSource).toContain('!define MULTIUSER_INSTALLMODE_INSTDIR "${MAINBINARYNAME}"');
  expect(installerSource).not.toMatch(/(?:StrCpy \$INSTDIR|!define (?:PLACEHOLDER_INSTALL_DIR|MULTIUSER_INSTALLMODE_INSTDIR)).*\$\{PRODUCTNAME\}/);
});
