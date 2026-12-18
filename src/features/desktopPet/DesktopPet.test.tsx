// @vitest-environment happy-dom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { PluginSlot } from "../../plugins/host";
import { PluginHost, pluginPages } from "../../plugins/registry";
import { defaultRules, parseRules, scheduledSlot, type Clip } from "./petRules";
import { rulesKey } from "./petController";
import { PetPlayer } from "./PetPlayer";
import * as spriteApi from "./sprite";
import { reportActivity, useExecutionActivity, watchActivity } from "../../plugins/workspaceActivity";
import { usePetReaction } from "./usePetReaction";
// Compile the lazy panel during test collection, outside DOM assertion timeouts.
import "./PetPage";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("./PetImage", () => ({ PetImage: ({clip, alt, onBroken}: {clip: Clip; alt?: string; onBroken?: () => void}) =>
  <img src={`${clip.name}.gif`} alt={alt} onError={onBroken} /> }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(), TauriEvent: { WINDOW_DESTROYED: "tauri://destroyed" } }));
const close = vi.hoisted(() => vi.fn());
const startDragging = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ close, startDragging }) }));
const stop = vi.fn();
beforeEach(() => {
  stop.mockReset();
  close.mockReset();
  startDragging.mockReset();
  vi.mocked(listen).mockReset().mockResolvedValue(stop);
});
function destroyed() {
  act(() => vi.mocked(listen).mock.calls[0][1]({ event: TauriEvent.WINDOW_DESTROYED, id: 1, payload: null }));
}
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.mocked(invoke).mockReset(); });

const key = "xizhou.desktop-pet";
const clips = ["one", "two"].map(name => ({ name }));
const rules = defaultRules(clips);
const pack = ["turn on", "sleep", "send", "good", "delete", "undo", "usageOver3Hours", "jump"].map(name => ({ name }));
const { Panel } = pluginPages.find(plugin => plugin.id === "pet")!;
const pageProps = { onClose: vi.fn() };
function mountMain() {
  return render(<StrictMode><PluginHost label="main"><PluginSlot slot="welcome" /><Panel {...pageProps} /></PluginHost></StrictMode>);
}

async function openFloatingFromInline() {
  await screen.findByLabelText("切换桌宠动作");
  fireEvent.click(await screen.findByText("桌面悬浮"));
}

it.each(["main", "desktop-pet"])("waits for the saved artwork before starting the opener in %s", async label => {
  vi.useFakeTimers();
  let finish!: () => void;
  const tx = { objectStore: () => ({get: () => ({result: {enabled:true, png:new Blob()}})}), oncomplete: () => {} };
  vi.stubGlobal("indexedDB", { open() {
    const request = { result: { transaction: () => tx, close: vi.fn() }, onsuccess: () => {} };
    finish = () => { request.onsuccess(); tx.oncomplete(); };
    return request;
  } });
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas.constructor.prototype, "getContext").mockReturnValue({clearRect:vi.fn(), setTransform:vi.fn(), resetTransform:vi.fn(), drawImage:vi.fn()});
  vi.spyOn(spriteApi, "prepareSprite").mockResolvedValue({ canvas, columns:8, png:new Blob(), pack:"white-v1",
    tracks:spriteApi.companionPack.clips.map(() => ({ delays: [2000, 2000], duration: 4000 })) });
  vi.mocked(invoke).mockResolvedValueOnce(pack);
  const view = render(<PluginHost label={label}><PluginSlot slot="welcome" /></PluginHost>);
  await act(async () => {});
  expect(view.container.querySelector("img")).toBeNull();
  act(() => vi.advanceTimersByTime(4000));
  await act(async () => finish());
  expect(screen.getByRole("img").getAttribute("aria-label")).toBe("招呼");
  act(() => vi.advanceTimersByTime(3900));
  expect(screen.getByRole("img").getAttribute("aria-label")).toBe("招呼");
  view.unmount();
});

it("preserves reactions across docking, replaces them immediately and resumes idle without replaying the opener", async () => {
  vi.useFakeTimers();
  vi.mocked(invoke).mockResolvedValueOnce(pack);
  const host = (key: string) => <PluginHost label="main"><PluginSlot slot={key === "welcome" ? "welcome" : "conversationDock"} /></PluginHost>;
  const view = render(host("welcome"));
  await act(async () => {});
  const src = () => view.container.querySelector("img")?.getAttribute("src");
  expect(src()).toBe("turn on.gif");
  act(() => reportActivity("messageAccepted"));
  view.rerender(host("dock"));
  expect(src()).toBe("send.gif");
  act(() => vi.advanceTimersByTime(2000));
  act(() => reportActivity("turnCompleted"));
  act(() => vi.advanceTimersByTime(2000));
  expect(src()).toBe("good.gif");
  act(() => vi.advanceTimersByTime(1000));
  expect(src()).toBe("sleep.gif");
  act(() => reportActivity("undo"));
  expect(src()).toBe("sleep.gif");
  act(() => reportActivity("threadDeleted"));
  expect(src()).toBe("delete.gif");
  fireEvent.click(screen.getByRole("button"));
  expect(src()).not.toBe("delete.gif");
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("fires once after three uninterrupted minutes and cancels on pause or switching turns", () => {
  vi.useFakeTimers();
  const hook = renderHook(({ id }: { id: string | null }) => {
    useExecutionActivity(id);
    return usePetReaction("inline", watchActivity).reaction;
  }, { initialProps: { id: "first" as string | null } });
  act(() => vi.advanceTimersByTime(179_000));
  hook.rerender({ id: null });
  act(() => vi.advanceTimersByTime(1000));
  expect(hook.result.current).toBeNull();
  hook.rerender({ id: "second" });
  act(() => vi.advanceTimersByTime(179_000));
  hook.rerender({ id: "third" });
  act(() => vi.advanceTimersByTime(1000));
  expect(hook.result.current).toBeNull();
  act(() => vi.advanceTimersByTime(179_000));
  expect(hook.result.current?.kind).toBe("longRunning");
  act(() => vi.advanceTimersByTime(180_000));
  expect(hook.result.current).toBeNull();
});

it("ignores missing clips, manual mode, hidden events and canceled hover", () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const config = defaultRules(pack);
  const view = render(<PetPlayer clips={pack.filter(c => c.name !== "send")} rules={config} reaction={{kind:"messageAccepted"}} />);
  const button = screen.getByRole("button");
  const src = () => button.querySelector("img")?.getAttribute("src");
  fireEvent.pointerOver(button);
  fireEvent.pointerOut(button);
  act(() => vi.advanceTimersByTime(300));
  expect(src()).toBe("sleep.gif");
  fireEvent.pointerOver(button);
  act(() => vi.advanceTimersByTime(300));
  expect(src()).toBe("jump.gif");
  fireEvent.pointerOut(button);
  expect(src()).toBe("sleep.gif");
  act(() => vi.advanceTimersByTime(60_000));
  expect(src()).toBe("sleep.gif");
  const before = src();
  view.rerender(<PetPlayer clips={pack} rules={{...config, automatic:false}} reaction={{kind:"messageAccepted"}} />);
  expect(src()).toBe(before);
  const hook = renderHook(() => usePetReaction("inline", watchActivity).reaction);
  hidden.mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  act(() => reportActivity("turnCompleted"));
  expect(hook.result.current).toBeNull();
});

it("does not reserve an empty slot without assets or load twice under strict mode", async () => {
  vi.mocked(invoke).mockResolvedValueOnce([]);
  mountMain();
  await screen.findByText("未找到桌宠素材");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText("切换桌宠动作")).toBeNull();
  vi.mocked(invoke).mockRejectedValueOnce("读取失败").mockResolvedValueOnce(clips);
  fireEvent.click(screen.getByText("重新读取"));
  expect((await screen.findByRole("alert")).textContent).toBe("读取失败");
  fireEvent.click(screen.getByText("重新读取"));
  await screen.findByLabelText("切换桌宠动作");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("cycles without consecutive duplicates", () => {
  const { container } = render(<PetPlayer clips={clips} rules={rules} />);
  const image = container.querySelector("img")!;
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("two.gif");
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("one.gif");
});

it("honors overnight ranges, priority, exclusive ends and manual mode", () => {
  const config = { ...rules, windows: [
    { from:"23:00", to:"06:00", clip:"one" }, { from:"05:00", to:"08:00", clip:"two" },
  ] };
  const at = (hour:number) => new Date(2026, 11, 14, hour, 0);
  expect(scheduledSlot(config,at(23))?.clip).toBe("one");
  expect(scheduledSlot(config,at(5))?.clip).toBe("one");
  expect(scheduledSlot(config,at(6))?.clip).toBe("two");
  expect(scheduledSlot(config,at(8))).toBeUndefined();
  expect(scheduledSlot({...config,automatic:false},at(23))).toBeUndefined();
});

it("keeps rotating during an unbound phase but only dozes after ten idle minutes", () => {
  vi.useFakeTimers();
  const list = [...clips, {name:"nap"}];
  const config = {...rules, bindings:{working:[], doze:["nap"]}};
  const view = render(<PetPlayer clips={list} rules={config} phase="working" />);
  const src = () => view.container.querySelector("img")?.getAttribute("src");
  act(()=>vi.advanceTimersByTime(60_000));
  expect(src()).toBe("two.gif");
  act(()=>vi.advanceTimersByTime(540_000));
  expect(src()).not.toBe("nap.gif");
  view.rerender(<PetPlayer clips={list} rules={config} phase="idle" />);
  act(()=>vi.advanceTimersByTime(600_000));
  expect(src()).toBe("nap.gif");
  fireEvent.click(screen.getByRole("button"));
  expect(src()).not.toBe("nap.gif");
});

it("returns from hover even without pointer leave, rotates naps and wakes on click", () => {
  vi.useFakeTimers();
  const list = ["base", "hello", "nap1", "nap2"].map(name => ({name}));
  const config = {...defaultRules(list), bindings:{hover:["hello"],doze:["nap1","nap2"]}};
  const view = render(<PetPlayer clips={list} rules={config} />);
  const button = screen.getByRole("button");
  const src = () => button.querySelector("img")?.getAttribute("src");
  fireEvent.pointerOver(button);
  act(() => vi.advanceTimersByTime(300));
  expect(src()).toBe("hello.gif");
  act(() => vi.advanceTimersByTime(3000));
  expect(src()).toBe("base.gif");
  act(() => vi.advanceTimersByTime(600_000));
  const nap = src();
  expect(nap).toMatch(/^nap/);
  act(() => vi.advanceTimersByTime(180_000));
  expect(src()).toMatch(/^nap/);
  expect(src()).not.toBe(nap);
  fireEvent.click(button);
  act(() => vi.advanceTimersByTime(5000));
  expect(src()).toBe("base.gif");
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("reports failed native drags and allows another gesture to retry", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  startDragging.mockRejectedValueOnce("无法拖动").mockResolvedValueOnce(undefined);
  render(<PluginHost label="desktop-pet" />);
  const button = await screen.findByLabelText("切换桌宠动作");
  function move() {
    fireEvent.pointerDown(button, {button:0,screenX:1,screenY:1});
    fireEvent.pointerMove(button, {buttons:1,screenX:11,screenY:11});
    fireEvent.pointerMove(button, {buttons:1,screenX:21,screenY:21});
  }
  await act(async () => move());
  expect(screen.getByRole("alert").textContent).toBe("无法拖动");
  await act(async () => move());
  expect(startDragging).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("times drag feedback independently of the native request and keeps manual-only choices", async () => {
  vi.useFakeTimers();
  let finish!: () => void;
  const moving = new Promise<void>(resolve => {finish = resolve;});
  const config = {...rules, bindings:{drag:["two"]}};
  const view = render(<PetPlayer clips={clips} rules={config} onDrag={()=>moving} />);
  const button = screen.getByRole("button");
  const src = () => button.querySelector("img")?.getAttribute("src");
  fireEvent.pointerDown(button, {button:0,screenX:1,screenY:1});
  fireEvent.pointerMove(button, {buttons:1,screenX:11,screenY:11});
  act(() => vi.advanceTimersByTime(2999));
  expect(src()).toBe("two.gif");
  act(() => vi.advanceTimersByTime(1));
  expect(src()).toBe("one.gif");
  await act(async () => finish());
  expect(src()).toBe("one.gif");
  view.rerender(<PetPlayer clips={clips} rules={{...config,automatic:false}} />);
  fireEvent.click(button, {detail:0});
  act(() => vi.advanceTimersByTime(90_000));
  expect(src()).toBe("two.gif");
});

it("ignores another role's overlapping time slot before resolving priority", () => {
  const config = {...defaultRules(pack), role:"小白", windows:["sleep","send"].map(clip=>({from:"11:00",to:"14:00",clip}))};
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026,11,17,12,0));
  const view = render(<PetPlayer clips={pack} rules={config} />);
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("send.gif");
});

it("rotates on the interval, pauses while hidden and clears the timer", () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const view = render(<PetPlayer clips={clips} rules={rules} />);
  act(()=>vi.advanceTimersByTime(60_000));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("two.gif");
  hidden.mockReturnValue(true);
  fireEvent(document,new Event("visibilitychange"));
  expect(vi.getTimerCount()).toBe(0);
  hidden.mockReturnValue(false);
  fireEvent(document,new Event("visibilitychange"));
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("restores the timed clip after a temporary click and respects minute boundaries", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026,11,14,11,59,55));
  const view=render(<PetPlayer clips={clips} rules={{...rules,intervalSeconds:300,windows:[{from:"12:00",to:"12:01",clip:"two"}]}} />);
  const image=view.container.querySelector("img")!;
  act(()=>vi.advanceTimersByTime(5000));
  expect(image.getAttribute("src")).toBe("two.gif");
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("one.gif");
  act(()=>vi.advanceTimersByTime(5000));
  expect(image.getAttribute("src")).toBe("two.gif");
  act(()=>vi.advanceTimersByTime(55_000));
  expect(image.getAttribute("src")).toBe("one.gif");
});

it("returns to the live time slot after a reaction and drops expired slots while hidden", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 14, 11, 59, 59));
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const config = { ...defaultRules(pack), windows: [{ from:"12:00", to:"12:01", clip:"jump" }] };
  const view = render(<PetPlayer clips={pack} rules={config} reaction={{kind:"messageAccepted"}} />);
  const src = () => view.container.querySelector("img")?.getAttribute("src");
  act(() => vi.advanceTimersByTime(3000));
  expect(src()).toBe("send.gif");
  view.rerender(<PetPlayer clips={pack} rules={config} />);
  expect(src()).toBe("jump.gif");
  hidden.mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  act(() => vi.advanceTimersByTime(60_000));
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  expect(src()).toBe("sleep.gif");
});

it("rejects invalid stored fields, unknown clips and invalid timers", () => {
  for (const patch of [{ command:"run" }, { initial:"missing" }, { intervalSeconds:1 }, { intervalSeconds:3601 },
    { windows:[{from:"24:00",to:"07:00",clip:"one"}] }, {windows:[{from:"07:00",to:"07:00",clip:"two"}]}]) {
    expect(()=>parseRules(JSON.stringify({...rules,...patch}),clips)).toThrow();
  }
});

it("keeps a filtered page and unsaved choice when folding the default gallery", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(Array.from({length:30}, (_, i) => ({name:`动作${i}`})));
  mountMain();
  const toggle = await screen.findByRole("button", { name:"默认表情", expanded:true });
  fireEvent.change(screen.getByRole("searchbox"), { target:{value:"动作"} });
  fireEvent.click(screen.getByLabelText("下一页"));
  fireEvent.click(screen.getByRole("button", {name:"动作25"}));
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(toggle.parentElement?.textContent).toContain("动作25");
  fireEvent.click(toggle);
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("动作");
  expect(screen.getByRole("button", {name:"动作25",pressed:true})).toBeTruthy();
  expect(localStorage.getItem(rulesKey)).toBeNull();
});

it("previews local changes and only saves valid rules on apply", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  mountMain();
  const interval = await screen.findByRole("spinbutton");
  fireEvent.click(screen.getByRole("button", { name: "two" }));
  expect(screen.getByAltText("默认表情预览").getAttribute("src")).toBe("two.gif");
  fireEvent.change(interval, { target: { value: "1" } });
  fireEvent.click(screen.getByText("应用规则"));
  expect(screen.getByRole("alert").textContent).toContain("轮播间隔");
  expect(localStorage.getItem(rulesKey)).toBeNull();
  fireEvent.change(interval, { target: { value: "180" } });
  fireEvent.click(screen.getByText("应用规则"));
  expect(JSON.parse(localStorage.getItem(rulesKey)!)).toEqual({ ...rules, initial: "two", intervalSeconds: 180 });
});

it("updates the floating player without loading the assets again", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  const view=render(<PluginHost label="desktop-pet" />);
  await screen.findByLabelText("切换桌宠动作");
  const key=rulesKey;
  localStorage.setItem(key,JSON.stringify({...rules,automatic:false,initial:"two"}));
  fireEvent(window,new StorageEvent("storage",{key}));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("two.gif");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("removes hidden media and restores the same clip without a still canvas", () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const view = render(<PetPlayer clips={clips} rules={rules} />);
  fireEvent.click(screen.getByRole("button"));
  hidden.mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  expect(view.container.querySelector("img, canvas")).toBeNull();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("two.gif");
});

it("allows retry after a broken clip even in a one-clip pack", () => {
  const view = render(<PetPlayer clips={clips.slice(0,1)} rules={rules} />);
  fireEvent.error(view.container.querySelector("img")!);
  fireEvent.click(screen.getByText("无法播放，点击切换"));
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("one.gif");
});

it("does not switch clips on drag and still allows keyboard activation", () => {
  const drag = vi.fn();
  const view = render(<PetPlayer clips={clips} rules={rules} onDrag={drag} />);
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
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  mountMain();
  await openFloatingFromInline();
  await waitFor(() => expect(screen.queryByLabelText("切换桌宠动作")).toBeNull());
  expect(invoke).toHaveBeenCalledWith("plugin:desktop-pet|set_visible", { visible: true });
  fireEvent.click(screen.getByText("关闭"));
  await waitFor(() => expect(localStorage.getItem(key)).toBe("off"));
});

it("keeps the inline player if the overlay cannot open", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockRejectedValueOnce("无法打开");
  mountMain();
  await openFloatingFromInline();
  expect((await screen.findByRole("alert")).textContent).toBe("无法打开");
  expect(screen.getByLabelText("切换桌宠动作")).toBeTruthy();
  expect(stop).toHaveBeenCalledOnce();
});

it("falls back to inline playback only if restoring a saved overlay fails", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(1).mockRejectedValueOnce("恢复失败").mockResolvedValueOnce(clips);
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
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("plugin:desktop-pet|set_visible", { visible: true }));
  destroyed();
  await act(async () => finish());
  expect(localStorage.getItem(key)).toBe("off");
  expect(stop).toHaveBeenCalledOnce();
});

it("restores floating with metadata only, syncs native destruction and reopens", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(2).mockResolvedValueOnce(null).mockResolvedValueOnce(clips);
  const view = render(<PluginHost label="main"><PluginSlot slot="welcome" /></PluginHost>);
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(listen).toHaveBeenCalledWith(TauriEvent.WINDOW_DESTROYED, expect.any(Function),
    { target: { kind: "Window", label: "desktop-pet" } });
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke).not.toHaveBeenCalledWith("plugin:desktop-pet|clips");
  expect(screen.queryByLabelText("切换桌宠动作")).toBeNull();
  view.rerender(<PluginHost label="main"><PluginSlot slot="welcome" /><Panel {...pageProps} /></PluginHost>);
  await screen.findByText(/2 个动作/);
  destroyed();
  expect(stop).toHaveBeenCalledOnce();
  expect(localStorage.getItem(key)).toBe("off");
  expect(screen.getByRole("button", { name: "关闭" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("桌面悬浮"));
  await waitFor(() => expect(localStorage.getItem(key)).toBe("floating"));
  expect(invoke).toHaveBeenCalledTimes(4);
});

it("keeps the existing close listener when showing the floating window again fails", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(2).mockResolvedValueOnce(null).mockResolvedValueOnce(clips).mockRejectedValueOnce("无法显示");
  mountMain();
  await screen.findByText(/2 个动作/);
  fireEvent.click(await screen.findByRole("button", { name: "桌面悬浮", pressed: true }));
  expect((await screen.findByRole("alert")).textContent).toBe("无法显示");
  expect(listen).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe("floating");
  destroyed();
  expect(stop).toHaveBeenCalledOnce();
  expect(localStorage.getItem(key)).toBe("off");
});

it("only reads previews on opening the page while off, reusing them on enable", async () => {
  localStorage.setItem(key, "off");
  const view = render(<PluginHost label="main"><PluginSlot slot="welcome" /></PluginHost>);
  await act(async () => {});
  expect(invoke).not.toHaveBeenCalled();
  expect(listen).not.toHaveBeenCalled();
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  view.rerender(<PluginHost label="main"><PluginSlot slot="welcome" /><Panel {...pageProps} /></PluginHost>);
  await screen.findByText(/2 个动作/);
  fireEvent.click(screen.getByText("窗口内"));
  await screen.findByLabelText("切换桌宠动作");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:desktop-pet|clips");
});

it("keeps the overlay bare and dismisses the menu without triggering a click, drag or close", async () => {
  let dismiss!: () => void;
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockReturnValueOnce(new Promise<void>(resolve => { dismiss = resolve; }));
  render(<PluginHost label="desktop-pet" />);
  const player = await screen.findByLabelText("切换桌宠动作");
  fireEvent.pointerEnter(player);
  fireEvent.pointerDown(player, {button:2});
  expect(screen.getAllByRole("button")).toEqual([player]);
  expect(player.getAttribute("title")).toBeNull();
  expect(fireEvent.contextMenu(player, { button:2 })).toBe(false);
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|show_menu", {keyboard:false, canChange:true, pinned:false});
  fireEvent.contextMenu(player);
  fireEvent.keyDown(player, { key:"Escape" });
  await act(async () => dismiss());
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(startDragging).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(player.querySelector("img")?.getAttribute("src")).toBe("one.gif");
});

it("pins the clip from menu opening, switches it manually and resumes without persisting changes", async () => {
  vi.useFakeTimers();
  let choose!: (choice: string) => void;
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockReturnValueOnce(new Promise(resolve => { choose = resolve; }))
    .mockResolvedValueOnce("change").mockResolvedValueOnce("resume");
  render(<PluginHost label="desktop-pet" />);
  await act(async () => {});
  const player = screen.getByLabelText("切换桌宠动作");
  const src = () => player.querySelector("img")?.getAttribute("src");
  fireEvent.click(player);
  expect(src()).toBe("two.gif");
  fireEvent.contextMenu(player, {button:0});
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|show_menu", {keyboard:true, canChange:true, pinned:false});
  act(() => vi.advanceTimersByTime(6000));
  expect(src()).toBe("one.gif");
  await act(async () => choose("pin"));
  act(() => vi.advanceTimersByTime(70000));
  expect(src()).toBe("two.gif");
  await act(async () => { fireEvent.contextMenu(player, {button:2}); });
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|show_menu", {keyboard:false, canChange:true, pinned:true});
  expect(src()).toBe("one.gif");
  fireEvent.click(player);
  expect(src()).toBe("two.gif");
  await act(async () => { fireEvent.contextMenu(player, {button:0}); });
  expect(src()).toBe("one.gif");
  expect(localStorage.getItem(rulesKey)).toBeNull();
});

it("keeps close available when assets or the menu fail and retries without playback controls", async () => {
  vi.mocked(invoke).mockRejectedValueOnce("读取失败").mockRejectedValueOnce("菜单失败").mockResolvedValueOnce("close");
  close.mockResolvedValueOnce(undefined);
  render(<PluginHost label="desktop-pet" />);
  const alert = await screen.findByText("读取失败");
  fireEvent.contextMenu(alert, {button:2});
  fireEvent.contextMenu(await screen.findByText("菜单失败"), {button:2});
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(invoke).toHaveBeenLastCalledWith("plugin:desktop-pet|show_menu", {keyboard:false, canChange:false, pinned:null});
});

it("does not change the saved preference when native close fails", async () => {
  localStorage.setItem(key, "floating");
  close.mockRejectedValueOnce(new Error("无法关闭"));
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockResolvedValueOnce("close");
  render(<PluginHost label="desktop-pet" />);
  fireEvent.contextMenu(await screen.findByLabelText("切换桌宠动作"), {button:2});
  expect((await screen.findByRole("alert")).textContent).toContain("无法关闭");
  expect(localStorage.getItem(key)).toBe("floating");
});

it("does not let the previous overlay's destroyed event replace an inline choice", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(1).mockResolvedValueOnce(null).mockResolvedValueOnce(clips);
  mountMain();
  await screen.findByText(/2 个动作/);
  fireEvent.click(screen.getByText("窗口内"));
  await screen.findByLabelText("切换桌宠动作");
  destroyed();
  expect(localStorage.getItem(key)).toBe("inline");
  expect(stop).toHaveBeenCalledOnce();
});

it("never starts the workbench or a second overlay in the plugin window", async () => {
  localStorage.setItem(key, "floating");
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  render(<PluginHost label="desktop-pet"><div>main</div></PluginHost>);
  await screen.findByLabelText("切换桌宠动作");
  expect(screen.queryByText("main")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("ignores a legacy pack selection and restores the original rules without touching other data", async () => {
  localStorage.setItem(key + ".pack", "legacy");
  localStorage.setItem(key + ".rules.custom", "old rules");
  localStorage.setItem(key + ".rules.local", JSON.stringify({ ...rules, initial: "two" }));
  vi.mocked(invoke).mockResolvedValueOnce(clips);
  const view = mountMain();
  expect((await screen.findByAltText("默认表情预览")).getAttribute("src")).toBe("two.gif");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:desktop-pet|clips");
  expect(view.container.querySelector('input[type="file"],textarea')).toBeNull();
  expect(screen.getByRole("button",{name:"导入 GIF"})).toBeTruthy();
  expect(screen.queryByText(/AI 编辑规则|JSON 接口/)).toBeNull();
  expect(localStorage.getItem(key + ".rules.custom")).toBe("old rules");
});

it("ignores late assets after unmount", async () => {
  let resolve!: (clips: Clip[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const view = mountMain();
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => resolve(clips));
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("releases the listener and ignores a mode change resolving after unmount", async () => {
  let finish!: () => void;
  vi.mocked(invoke).mockResolvedValueOnce(clips).mockReturnValueOnce(new Promise<void>(done => { finish = done; }));
  const view = mountMain();
  await openFloatingFromInline();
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
  expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:desktop-pet|count");
});
