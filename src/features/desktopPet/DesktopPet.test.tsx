// @vitest-environment happy-dom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { PluginHost, WorkspacePlugins, pluginSettings } from "../../plugins/registry";
import { PetPlayer } from "./PetPlayer";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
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
});

it("restores floating mode once and follows a close from the other window", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]);
  mountMain();
  await screen.findByText("桌面悬浮");
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(screen.queryByLabelText("切换桌宠动作")).toBeNull();
  fireEvent(window, new StorageEvent("storage", { key, newValue: "off" }));
  expect(screen.getByRole("button", { name: "关闭" }).getAttribute("aria-pressed")).toBe("true");
});

it("never starts the workbench or a second overlay in the plugin window", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]);
  render(<PluginHost label="desktop-pet"><div>main</div></PluginHost>);
  await screen.findByLabelText("切换桌宠动作");
  expect(screen.queryByText("main")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("releases storage subscription and ignores late assets after unmount", async () => {
  const remove = vi.spyOn(window, "removeEventListener");
  localStorage.setItem(key, "floating");
  let resolve!: (clips: string[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const view = mountMain();
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  remove.mockClear();
  view.unmount();
  expect(remove).toHaveBeenCalledWith("storage", expect.any(Function));
  await act(async () => resolve(["one.gif"]));
  expect(invoke).toHaveBeenCalledTimes(1);
});
