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
import { curated } from "./petCatalog";
// Compile the lazy panel during test collection, outside DOM assertion timeouts.
import "./PetPage";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("./PetImage", () => ({ PetImage: ({clip,alt}: {clip: {src: string}; alt?: string}) => <img src={clip.src} alt={alt} /> }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {}, TauriEvent: { WINDOW_DESTROYED: "tauri://destroyed" } }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(() => { cleanup(); localStorage.clear(); vi.resetAllMocks(); vi.useRealTimers(); });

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

it("keeps recommendations live when confirming, disabling and restoring a single role", async () => {
  const pack = Array.from(curated, tag => ({ name: tag, tag }));
  vi.mocked(invoke).mockResolvedValueOnce(pack);
  main();
  const role = await screen.findByLabelText("播放角色");
  const select = (value: string) => fireEvent.change(role, {target:{value}});
  const message = () => screen.getByLabelText("发送消息").textContent;
  select("小白");
  fireEvent.click(screen.getByText("动作关联"));
  click("发送消息");
  click("确定");
  click("应用规则");
  expect(JSON.parse(localStorage.getItem(rulesKey)!).bindings).toEqual({});
  click("发送消息");
  click("不触发");
  click("应用规则");
  expect(parseRules(localStorage.getItem(rulesKey)!, pack).scopes.messageAccepted).toEqual(["小白"]);
  select("小金毛");
  expect(message()).toBe("3 个随机动作");
  select("双狗");
  expect(message()).toContain("握手");
  select("");
  expect(message()).toBe("4 个随机动作");
  select("小白");
  expect(message()).toBe("不触发");
  click("发送消息");
  click("跟随推荐");
  expect(message()).toBe("2 个随机动作");
  select("");
  expect(message()).toBe("6 个随机动作");
  click("发送消息");
  click("不触发");
  select("双狗");
  expect(message()).toBe("不触发");
});

it("recovers missing references locally and writes only on explicit apply", async () => {
  const slot = {from:"09:00", to:"10:00", clip:wave.name};
  const saved = JSON.stringify({...defaultRules(clips), automatic:false, intervalSeconds:180, initial:"missing",
    bindings:{hover:[], messageAccepted:["missing",wave.name], working:["missing"]}, scopes:{working:["小白","双狗"]},
    windows:[slot, {...slot, clip:"missing"}]});
  localStorage.setItem(rulesKey, saved);
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  main();
  expect((await screen.findByRole("alert")).textContent).toContain("失效关联");
  await act(async () => click("关闭"));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(localStorage.getItem(rulesKey)).toBe(saved);
  expect(() => parseRules(saved, clips)).toThrow();
  click("应用规则");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(parseRules(localStorage.getItem(rulesKey)!, clips)).toEqual({...defaultRules(clips), automatic:false, intervalSeconds:180,
    bindings:{hover:[], messageAccepted:[wave.name], working:[]}, scopes:{working:["小白","双狗"]}, windows:[slot]});
});

it("allows replacing malformed settings with defaults without overwriting them on deletion", async () => {
  localStorage.setItem(rulesKey, "{");
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockResolvedValueOnce([]);
  main();
  expect((await screen.findByRole("alert")).textContent).toContain("默认规则");
  click("招手");
  click("删除表情");
  await act(async () => click("确认删除"));
  expect(localStorage.getItem(rulesKey)).toBe("{");
  click("恢复默认");
  click("应用规则");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(JSON.parse(localStorage.getItem(rulesKey)!)).toEqual(defaultRules([original,nod]));
});

it("imports a curated folder and persists a role and multiple actions without losing the library", async()=>{
  localStorage.setItem(modeKey,"off");
  localStorage.setItem(rulesKey, JSON.stringify({...defaultRules([original]),bindings:{messageAccepted:[original.name]}}));
  const path="D:/test-pets";
  const tagged=[{...wave,tag:"小白/打招呼/挥手_17弹"},{...nod,tag:"小白/倾听/我在听_2弹"}];
  vi.mocked(open).mockResolvedValue(path);
  vi.mocked(invoke).mockResolvedValueOnce([original]).mockResolvedValueOnce(tagged).mockResolvedValueOnce([]);
  main();
  await screen.findByText(/1 个动作/);
  click("导入文件夹");
  await act(async()=>click(`仅精选 · ${curated.size}`));
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|edit_library",{change:{type:"folder",path,selected:[...curated]}});
  expect(screen.getByRole("status").textContent).toContain("2 个新动作");
  fireEvent.change(screen.getByLabelText("播放角色"),{target:{value:"小白"}});
  expect(screen.queryByRole("button",{name:"摸摸头"})).toBeNull();
  fireEvent.click(screen.getByText("动作关联"));
  click("发送消息");
  const dialog=screen.getByRole("dialog");
  for(const item of tagged) fireEvent.click(dialog.querySelector(`button[title="${item.label}"]`)!);
  click("确定");
  click("应用规则");
  const saved=parseRules(localStorage.getItem(rulesKey)!,[original,...tagged]);
  expect(saved.role).toBe("小白");
  expect(saved.bindings.messageAccepted).toEqual([original.name,wave.name,nod.name]);
  const revision = localStorage.getItem(libraryKey);
  click("导入文件夹");
  await act(async()=>click("全部 GIF"));
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|edit_library",{change:{type:"folder",path,selected:null}});
  expect(screen.getByRole("status").textContent).toContain("已在素材库");
  expect(localStorage.getItem(libraryKey)).toBe(revision);
});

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
  // Keep scheduled playback outside this test of draft vs applied bindings.
  vi.setSystemTime(new Date(2026, 0, 1, 9, 30));
  const rules = defaultRules(clips);
  rules.windows = [wave, nod].map(c => ({from:"10:00",to:"11:00",clip:c.name}));
  rules.bindings.hover = [nod.name];
  localStorage.setItem(rulesKey, JSON.stringify(rules));
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockResolvedValue([]);
  main();
  const player = await screen.findByLabelText("切换桌宠动作");
  const bindings = await screen.findByText("动作关联");
  expect(screen.queryByLabelText("删除表情")).toBeNull();
  fireEvent.click(bindings);
  click("发送消息");
  fireEvent.click(screen.getByRole("dialog").querySelector('button[title="招手"]')!);
  click("确定");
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
  expect(JSON.parse(localStorage.getItem(rulesKey)!).bindings.messageAccepted).toEqual([wave.name]);
  click("删除表情");
  click("取消");
  expect(invoke).toHaveBeenCalledTimes(2);
  click("删除表情");
  await act(async () => click("确认删除"));
  const saved = parseRules(localStorage.getItem(rulesKey)!, [original,nod]);
  expect(saved).toEqual({...rules, bindings:{...rules.bindings,messageAccepted:[]}, windows: rules.windows.slice(1)});
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("91");
  expect(screen.getByLabelText("发送消息").textContent).toBe("不触发");
});

it("keeps the default and new time slots in the selected role when an asset disappears", async () => {
  const saved = JSON.stringify({ ...defaultRules(clips), initial: wave.name, role: "自定义" });
  localStorage.setItem(rulesKey, saved);
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockResolvedValue([]);
  main();
  await screen.findByLabelText("播放角色");
  click("删除表情");
  await act(async () => click("确认删除"));
  click("添加时段");
  expect(screen.getByLabelText("时段 1 表情").textContent).toBe(nod.label);
  expect(JSON.parse(localStorage.getItem(rulesKey)!).initial).toBe(nod.name);
  expect(parseRules(saved, [original, nod], vi.fn()).initial).toBe(nod.name);
});

it("resets an obsolete scene filter after deleting its last clip", async () => {
  vi.mocked(invoke).mockResolvedValueOnce([original, wave]).mockResolvedValue([]);
  main();
  fireEvent.change(await screen.findByLabelText("场景分类"), { target: { value: "其他" } });
  click("招手");
  click("删除表情");
  await act(async () => click("确认删除"));
  expect(screen.getByRole("button", { name: "摸摸头" })).toBeTruthy();
  expect((screen.getByLabelText("场景分类") as HTMLSelectElement).value).toBe("");
});

it("resolves GIF sources from the current library without discarding local files", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockResolvedValue([]);
  main();
  await screen.findByText("精灵图");
  click("精灵图");
  click("制作与导入");
  fireEvent.click(screen.getByRole("menuitem", { name: "从 GIF 制作" }));
  fireEvent.change(document.querySelector('.pet-gif-maker input[type="file"]')!, {
    target: { files: [new File(["gif"], "local.gif")] },
  });
  click("工作：从表情库选择");
  fireEvent.click(screen.getByRole("dialog").querySelector('button[title="招手"]')!);
  click("确定");
  click("GIF 表情");
  click("招手");
  click("重命名");
  fireEvent.change(screen.getByLabelText("表情名称"), {target: {value: "挥手"}});
  await act(async () => click("保存"));
  click("精灵图");
  expect(screen.getByLabelText("工作：从表情库选择").textContent).toBe("挥手");
  click("GIF 表情");
  click("删除表情");
  await act(async () => click("确认删除"));
  click("精灵图");
  expect(screen.getByLabelText("待机：从表情库选择").textContent).toBe("local.gif");
  expect(screen.getByLabelText("工作：从表情库选择").textContent).toContain("已删除");
  expect(screen.getByText("生成预览").hasAttribute("disabled")).toBe(true);
  click("清除工作素材");
  expect(screen.getByText("生成预览").hasAttribute("disabled")).toBe(false);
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
  expect(migrated).toEqual({...rules, intervalSeconds:89, bindings:{...rules.bindings, messageAccepted:[]}});
  for (const bad of [{hover:"custom:0"},{opening:123}]) {
    expect(() => parseRules(JSON.stringify({...rules,bindings:{...rules.bindings,...bad}}), pack)).toThrow();
  }
  for (const scopes of [null, {hover:[]}, {hover:["未知"]}, {hover:["小白"]}]) {
    expect(() => parseRules(JSON.stringify({...rules, bindings:{hover:[wave.name]}, scopes}), pack)).toThrow();
  }
});
