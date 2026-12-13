// @vitest-environment happy-dom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { PluginHost, WorkspacePlugins, pluginSettings } from "../../plugins/registry";
import { PetPlayer } from "./PetPlayer";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(), TauriEvent: { WINDOW_DESTROYED: "tauri://destroyed" } }));
const close = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ close }) }));
const stop = vi.fn();
beforeEach(() => {
  stop.mockReset();
  close.mockReset();
  vi.mocked(listen).mockReset().mockResolvedValue(stop);
});
function destroyed() {
  act(() => vi.mocked(listen).mock.calls[0][1]({ event: TauriEvent.WINDOW_DESTROYED, id: 1, payload: null }));
}
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.mocked(invoke).mockReset(); });

const key = "xizhou.desktop-pet";
function mountMain() {
  const { Panel } = pluginSettings.find(plugin => plugin.id === "pet")!;
  return render(<StrictMode><PluginHost label="main"><WorkspacePlugins /><Panel /></PluginHost></StrictMode>);
}

it("does not reserve an empty slot without assets or load twice under strict mode", async () => {
  vi.mocked(invoke).mockResolvedValueOnce([]);
  mountMain();
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  expect(screen.queryByLabelText("切换桌宠动作")).toBeNull();
  expect(screen.getByText(/将 GIF 放入/)).toBeTruthy();
});

it("cycles without consecutive duplicates", () => {
  const { container } = render(<PetPlayer clips={["one.gif", "two.gif"]} />);
  const image = container.querySelector("img")!;
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("two.gif");
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("one.gif");
});

it("removes hidden media and restores the same clip without a still canvas", () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const view = render(<PetPlayer clips={["one.gif", "two.gif"]} />);
  fireEvent.click(screen.getByRole("button"));
  hidden.mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  expect(view.container.querySelector("img, canvas")).toBeNull();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("two.gif");
});

it("allows retry after a broken clip even in a one-clip pack", () => {
  const view = render(<PetPlayer clips={["one.gif"]} />);
  fireEvent.error(view.container.querySelector("img")!);
  fireEvent.click(screen.getByText("无法播放，点击切换"));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("one.gif");
});

it("does not switch clips on drag and still allows keyboard activation", () => {
  const drag = vi.fn();
  const view = render(<PetPlayer clips={["one.gif", "two.gif"]} onDrag={drag} />);
  const button = screen.getByRole("button");
  fireEvent.pointerDown(button, { button: 0, screenX: 10, screenY: 10 });
  fireEvent.pointerMove(button, { buttons: 1, screenX: 20, screenY: 20 });
  fireEvent.click(button, { detail: 1 });
  expect(drag).toHaveBeenCalledTimes(1);
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("one.gif");
  fireEvent.click(button, { detail: 0 });
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("two.gif");
});

it("does not mount the main UI or activate plugins for unknown windows", () => {
  const view = render(<PluginHost label="unknown"><div>main</div></PluginHost>);
  expect(view.container.children).toHaveLength(0);
  expect(invoke).not.toHaveBeenCalled();
});

it("moves to a single floating window and disables inline playback", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]);
  mountMain();
  fireEvent.click(await screen.findByText("桌面悬浮"));
  await waitFor(() => expect(screen.queryByLabelText("切换桌宠动作")).toBeNull());
  expect(invoke).toHaveBeenCalledWith("set_desktop_pet", { visible: true });
  fireEvent.click(screen.getByText("关闭"));
  await waitFor(() => expect(localStorage.getItem(key)).toBe("off"));
});

it("keeps the inline player if the overlay cannot open", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]).mockRejectedValueOnce("无法打开");
  mountMain();
  fireEvent.click(await screen.findByText("桌面悬浮"));
  expect((await screen.findByRole("alert")).textContent).toBe("无法打开");
  expect(screen.getByLabelText("切换桌宠动作")).toBeTruthy();
  expect(stop).toHaveBeenCalledOnce();
});

it("falls back to inline playback only if restoring a saved overlay fails", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(1).mockRejectedValueOnce("恢复失败").mockResolvedValueOnce(["one.gif"]);
  mountMain();
  expect((await screen.findByRole("alert")).textContent).toBe("恢复失败");
  expect(screen.getByLabelText("切换桌宠动作")).toBeTruthy();
  expect(localStorage.getItem(key)).toBe("floating");
  expect(stop).toHaveBeenCalledOnce();
});

it("keeps a native close that arrives before the open command completes", async () => {
  localStorage.setItem(key, "floating");
  let finish!: () => void;
  vi.mocked(invoke).mockResolvedValueOnce(1).mockReturnValueOnce(new Promise<void>(done => { finish = done; }));
  mountMain();
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("set_desktop_pet", { visible: true }));
  destroyed();
  await act(async () => finish());
  expect(localStorage.getItem(key)).toBe("off");
  expect(stop).toHaveBeenCalledOnce();
});

it("restores floating with metadata only, syncs native destruction and reopens", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(2);
  mountMain();
  await screen.findByRole("button", { name: "桌面悬浮", pressed: true });
  expect(listen).toHaveBeenCalledWith(TauriEvent.WINDOW_DESTROYED, expect.any(Function),
    { target: { kind: "Window", label: "desktop-pet" } });
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke).not.toHaveBeenCalledWith("desktop_pet_clips");
  expect(screen.queryByLabelText("切换桌宠动作")).toBeNull();
  destroyed();
  expect(stop).toHaveBeenCalledOnce();
  expect(localStorage.getItem(key)).toBe("off");
  expect(screen.getByRole("button", { name: "关闭" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("桌面悬浮"));
  await waitFor(() => expect(localStorage.getItem(key)).toBe("floating"));
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("keeps the existing close listener when showing the floating window again fails", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(2).mockResolvedValueOnce(null).mockRejectedValueOnce("无法显示");
  mountMain();
  fireEvent.click(await screen.findByRole("button", { name: "桌面悬浮", pressed: true }));
  expect((await screen.findByRole("alert")).textContent).toBe("无法显示");
  expect(listen).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe("floating");
  destroyed();
  expect(stop).toHaveBeenCalledOnce();
  expect(localStorage.getItem(key)).toBe("off");
});

it("does not read any assets while off until the settings page asks for the count", async () => {
  localStorage.setItem(key, "off");
  const view = render(<PluginHost label="main"><WorkspacePlugins /></PluginHost>);
  await act(async () => {});
  expect(invoke).not.toHaveBeenCalled();
  expect(listen).not.toHaveBeenCalled();
  const { Panel } = pluginSettings.find(plugin => plugin.id === "pet")!;
  vi.mocked(invoke).mockResolvedValueOnce(3).mockResolvedValueOnce(["one.gif"]);
  view.rerender(<PluginHost label="main"><WorkspacePlugins /><Panel /></PluginHost>);
  await screen.findByText(/3 个动作/);
  expect(invoke).toHaveBeenCalledExactlyOnceWith("desktop_pet_count");
  fireEvent.click(screen.getByText("窗口内"));
  await screen.findByLabelText("切换桌宠动作");
  expect(invoke).toHaveBeenLastCalledWith("desktop_pet_clips");
});

it("does not change the saved preference when native close fails", async () => {
  localStorage.setItem(key, "floating");
  close.mockRejectedValueOnce(new Error("无法关闭"));
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]);
  render(<PluginHost label="desktop-pet" />);
  await screen.findByLabelText("切换桌宠动作");
  fireEvent.click(screen.getByLabelText("关闭桌宠"));
  expect((await screen.findByRole("alert")).textContent).toContain("无法关闭");
  expect(localStorage.getItem(key)).toBe("floating");
});

it("does not let the previous overlay's destroyed event replace an inline choice", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(1).mockResolvedValueOnce(null).mockResolvedValueOnce(["one.gif"]);
  mountMain();
  await screen.findByRole("button", { name: "桌面悬浮", pressed: true });
  fireEvent.click(screen.getByText("窗口内"));
  await screen.findByLabelText("切换桌宠动作");
  destroyed();
  expect(localStorage.getItem(key)).toBe("inline");
  expect(stop).toHaveBeenCalledOnce();
});

it("never starts the workbench or a second overlay in the plugin window", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]);
  render(<PluginHost label="desktop-pet"><div>main</div></PluginHost>);
  await screen.findByLabelText("切换桌宠动作");
  expect(screen.queryByText("main")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("ignores late assets after unmount", async () => {
  let resolve!: (clips: string[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const view = mountMain();
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => resolve(["one.gif"]));
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("releases the listener and ignores a mode change resolving after unmount", async () => {
  let finish!: () => void;
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]).mockReturnValueOnce(new Promise<void>(done => { finish = done; }));
  const view = mountMain();
  fireEvent.click(await screen.findByText("桌面悬浮"));
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  view.unmount();
  expect(stop).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(localStorage.getItem(key)).toBeNull();
});

it("disposes a listener that registers after unmount without creating a window", async () => {
  localStorage.setItem(key, "floating");
  let finish!: (fn: () => void) => void;
  vi.mocked(listen).mockReturnValueOnce(new Promise(done => { finish = done; }));
  vi.mocked(invoke).mockResolvedValueOnce(1);
  const view = mountMain();
  await waitFor(() => expect(listen).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => finish(stop));
  expect(stop).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledExactlyOnceWith("desktop_pet_count");
});
