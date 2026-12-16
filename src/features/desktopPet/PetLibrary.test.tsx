// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { PluginSlot } from "../../plugins/host";
import { PluginHost, pluginPages } from "../../plugins/registry";
import { reportActivity } from "../../plugins/workspaceActivity";
import { libraryKey, rulesKey } from "./petController";
import { defaultRules, parseRules, type Clip } from "./petRules";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {}, TauriEvent: { WINDOW_DESTROYED: "tauri://destroyed" } }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(() => { cleanup(); localStorage.clear(); vi.resetAllMocks(); });

const original = { name: "sleep", src: "sleep.gif" };
const wave = { name: "custom:7", label: "招手", src: "wave.gif" };
const nod = { name: "custom:8", label: "点头", src: "nod.gif" };
const clips = [original, wave, nod];
const { Panel } = pluginPages.find(plugin => plugin.id === "pet")!;
const modeKey = "xizhou.desktop-pet";
function main() {
  return render(<PluginHost label="main"><PluginSlot slot="welcome" /><Panel onClose={vi.fn()} /></PluginHost>);
}
function click(name: string) { fireEvent.click(screen.getByRole("button", { name })); }

it("imports multiple GIFs without an original pack, recovers after cancellation and failure, and preserves off mode", async () => {
  localStorage.setItem(modeKey, "off");
  const paths = ["wave.gif", "nod.gif"];
  vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValue(paths);
  let finish!: (value: Clip[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => {finish = resolve;})).mockRejectedValueOnce("GIF 帧损坏").mockResolvedValueOnce([wave, nod]);
  main();
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  expect(screen.queryByText("未找到桌宠素材")).toBeNull();
  await act(async () => finish([]));
  await screen.findByText("未找到桌宠素材");
  await act(async () => click("导入 GIF"));
  expect(invoke).toHaveBeenCalledOnce();
  await act(async () => click("导入 GIF"));
  expect(screen.getByRole("alert").textContent).toContain("GIF 帧损坏");
  await act(async () => click("导入 GIF"));
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|edit_library", { change: { type: "import", paths } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText(/2 个动作/)).toBeTruthy();
  expect(screen.queryByLabelText("切换桌宠动作")).toBeNull();
  expect(localStorage.getItem(modeKey)).toBe("off");
  expect(localStorage.getItem(libraryKey)).toBeTruthy();
  expect(localStorage.getItem(rulesKey)).toBeNull();
  click("窗口内");
  await screen.findByLabelText("切换桌宠动作");
});

it("uses saved bindings, retains them across rename, and only removes deleted references from saved and draft rules", async () => {
  const rules = defaultRules(clips);
  rules.windows = [wave, nod].map(c => ({from:"10:00",to:"11:00",clip:c.name}));
  rules.bindings.hover = nod.name;
  localStorage.setItem(rulesKey, JSON.stringify(rules));
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockResolvedValue([]);
  main();
  const player = await screen.findByLabelText("切换桌宠动作");
  expect(screen.queryByLabelText("删除表情")).toBeNull();
  fireEvent.click(screen.getByText("动作关联"));
  fireEvent.change(screen.getByLabelText("发送消息"), {target:{value:wave.name}});
  act(() => reportActivity("messageAccepted"));
  expect(player.querySelector("img")?.getAttribute("src")).not.toBe(wave.src);
  click("应用规则");
  act(() => reportActivity("messageAccepted"));
  expect(screen.getByLabelText("切换桌宠动作").querySelector("img")?.getAttribute("src")).toBe(wave.src);
  fireEvent.change(screen.getByRole("spinbutton"), {target:{value:"91"}});
  click("招手");
  click("重命名");
  fireEvent.change(screen.getByLabelText("表情名称"), {target:{value:"挥手"}});
  await act(async () => click("保存"));
  expect(screen.getByRole("button", {name:"挥手"})).toBeTruthy();
  expect(JSON.parse(localStorage.getItem(rulesKey)!).bindings.messageAccepted).toBe(wave.name);
  click("删除表情");
  click("取消");
  expect(invoke).toHaveBeenCalledTimes(2);
  click("删除表情");
  await act(async () => click("确认删除"));
  const saved = parseRules(localStorage.getItem(rulesKey)!, [original,nod]);
  expect(saved).toEqual({...rules, windows: rules.windows.slice(1)});
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("91");
  expect((screen.getByLabelText("发送消息") as HTMLSelectElement).value).toBe("");
});

it("closes the overlay and clears invalid preferences when removing the only clip", async () => {
  localStorage.setItem(modeKey, "floating");
  localStorage.setItem(rulesKey, JSON.stringify(defaultRules([wave])));
  vi.mocked(invoke).mockResolvedValueOnce(1).mockResolvedValueOnce(null).mockResolvedValueOnce([wave]).mockResolvedValue([]);
  main();
  await screen.findByText(/1 个动作/);
  click("删除表情");
  await act(async () => click("确认删除"));
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|set_visible", {visible:false});
  expect(localStorage.getItem(modeKey)).toBe("off");
  expect(localStorage.getItem(rulesKey)).toBeNull();
  expect(screen.getByText("未找到桌宠素材")).toBeTruthy();
});

it("ignores a stale overlay read completing after the library changed", async () => {
  let finish!: (value: Clip[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => {finish = resolve;})).mockResolvedValueOnce([wave]);
  render(<PluginHost label="desktop-pet" />);
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  fireEvent(window, new StorageEvent("storage", {key:libraryKey}));
  const player = await screen.findByLabelText("切换桌宠动作");
  await act(async () => finish([original]));
  expect(player.querySelector("img")?.getAttribute("src")).toBe(wave.src);
});

it("fills missing actions without resetting saved rules and rejects invalid targets", () => {
  const pack = [...clips, {name:"send",src:"send.gif"}];
  const rules = defaultRules(pack);
  const old = { ...rules, bindings: undefined, intervalSeconds: 89 };
  expect(parseRules(JSON.stringify(old), pack)).toEqual({...rules, intervalSeconds:89});
  const migrated = parseRules(JSON.stringify({...old, bindings:{messageAccepted:"", obsolete:"sleep"}}), pack);
  expect(migrated).toEqual({...rules, intervalSeconds:89, bindings:{...rules.bindings, messageAccepted:""}});
  for (const bad of [{hover:"custom:0"},{opening:123}]) {
    expect(() => parseRules(JSON.stringify({...rules,bindings:{...rules.bindings,...bad}}), pack)).toThrow();
  }
});
