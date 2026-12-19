// @vitest-environment happy-dom
import { StrictMode, useEffect, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Notebook } from "lucide-react";
import type { PluginPageProps, PluginProviderProps, ShellPlugin } from "./api";
import { createPluginHost, PluginSlot } from "./host";
import { reportActivity, useComposerActivity, watchActivity } from "./workspaceActivity";
import { rejected } from "./registry";
import { AgentPluginPage } from "./AgentPluginPage";
import { appendOpenAiBuiltinModels, defaultConversation } from "../features/models/channels";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("sends only typing boundaries and closes a burst on timeout, blur, thread changes or unmount", () => {
  vi.useFakeTimers();
  const receive = vi.fn();
  const stop = watchActivity(["typingStarted", "typingStopped"], receive);
  function Composer({thread}: {thread:string}) {
    const [text, setText] = useState("");
    const typing = useComposerActivity(thread, !!text);
    return <textarea value={text} onChange={event=>{typing.input();setText(event.target.value);}} onBlur={typing.stop} />;
  }
  try {
    const view = render(<Composer thread="a" />);
    const input = screen.getByRole("textbox");
    const type = (value:string) => fireEvent.change(input, {target:{value}});
    type("a");
    act(() => vi.advanceTimersByTime(1500));
    type("ab");
    act(() => vi.advanceTimersByTime(1999));
    expect(receive.mock.calls).toEqual([["typingStarted"]]);
    act(() => vi.advanceTimersByTime(1));
    type("abc");
    fireEvent.blur(input);
    type("abcd");
    view.rerender(<Composer thread="b" />);
    type("abcde");
    view.unmount();
    expect(receive.mock.calls).toEqual(Array(4).fill([["typingStarted"],["typingStopped"]]).flat());
    expect(vi.getTimerCount()).toBe(0);
  } finally { stop(); vi.useRealTimers(); }
});

// These fixtures import no application features and must never appear in the production catalog.
const notes = {
  apiVersion: 1, id: "notes",
  page: { label: "笔记", Icon: Notebook, Panel: () => <div>笔记正文</div> },
  widgets: { welcome: () => <span>便签</span>, conversationDock: () => <span>速记</span> },
  window: { label: "notes-window", View: () => <span>独立笔记</span> },
} as const satisfies ShellPlugin;
const clock = {
  apiVersion: 1, id: "clock",
  page: { label: "时钟", Icon: Notebook, Panel: () => <div>时钟设置</div> },
  widgets: { welcome: () => <span>时间</span> },
} as const satisfies ShellPlugin;

it("retains only an open editor across navigation and releases it on exit", () => {
  function Panel({ active, setRetained }: PluginPageProps) {
    return <><input aria-label="草稿" /><button onClick={() => setRetained?.(true)}>编辑</button>
      <button onClick={() => setRetained?.(false)}>退出</button>{active && <span>笔记前台</span>}</>;
  }
  const { PluginHost, pluginPages } = createPluginHost([{ ...notes, page: { ...notes.page, Panel } }, clock]);
  const page = (id: string) => <StrictMode><PluginHost label="main">
    {pluginPages.map(p => <AgentPluginPage key={p.id} active={p.id === id} Panel={p.Panel} onClose={vi.fn()}
      channelId={null} settings={defaultConversation()} loadModels={vi.fn()} askAgent={vi.fn()} />)}
  </PluginHost></StrictMode>;
  const view = render(page("conversation"));
  expect(screen.queryByLabelText("草稿")).toBeNull();
  view.rerender(page("notes"));
  const draft = screen.getByLabelText("草稿");
  fireEvent.change(draft, { target: { value: "保留" } });
  fireEvent.click(screen.getByText("编辑"));
  view.rerender(page("clock"));
  expect(screen.getByText("时钟设置")).toBeTruthy();
  expect(screen.queryByText("笔记前台")).toBeNull();
  expect(draft.closest("[hidden][inert]")).toBeTruthy();
  view.rerender(page("notes"));
  expect(screen.getByDisplayValue("保留")).toBe(draft);
  expect(screen.queryByText("时钟设置")).toBeNull();
  fireEvent.click(screen.getByText("退出"));
  view.rerender(page("conversation"));
  expect(screen.queryByLabelText("草稿")).toBeNull();
});

it("scopes a plugin model to its page and channel without replacing the draft or changing main settings", async () => {
  const agent = vi.fn(async () => "done");
  const request = { prompt: "test", instructions: "", tools: [], signal: new AbortController().signal };
  function Panel({ askAgent, renderModelPicker }: PluginPageProps) {
    return <><input aria-label="草稿" />{renderModelPicker?.({ scope: "笔记", disabled: false })}
      <button onClick={() => void askAgent?.(request)}>发送</button></>;
  }
  const { PluginHost, pluginPages } = createPluginHost([{ ...notes, page: { ...notes.page, Panel } }]);
  const catalog = appendOpenAiBuiltinModels([]);
  const loadModels = vi.fn(async () => catalog);
  const page = (channelId: string, modelId: string) => <PluginHost label="main">
    <AgentPluginPage Panel={pluginPages[0].Panel} onClose={vi.fn()} channelId={channelId}
      settings={{ ...defaultConversation(), modelId }} loadModels={loadModels} askAgent={agent} />
  </PluginHost>;
  const view = render(page("a", "main"));
  const draft = screen.getByLabelText("草稿");
  fireEvent.change(draft, { target: { value: "保留" } });
  expect(loadModels).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /笔记模型：跟随主对话/ }));
  fireEvent.click(await screen.findByRole("button", { name: catalog[0].model }));
  view.rerender(page("a", "changed"));
  fireEvent.click(screen.getByText("发送"));
  expect(agent).toHaveBeenLastCalledWith(request, expect.objectContaining({ modelId: catalog[0].model }));
  view.rerender(page("b", "another"));
  expect(screen.getByDisplayValue("保留")).toBe(draft);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("发送"));
  expect(agent).toHaveBeenLastCalledWith(request, expect.objectContaining({ modelId: "another" }));
});

it("registers two plugins, keeps the first on conflicts and rejects reserved routes and unsupported API versions", () => {
  expect(rejected).toEqual([]);
  const result = createPluginHost([notes, clock, notes,
    {...clock, id:"conversation"}, {...clock,id:"skills"}, {...clock,id:""},
    {...notes,id:"duplicate"}, {...notes,id:"reserved",window:{...notes.window,label:"main"}},
    {...clock,id:"future",apiVersion:2} as unknown as ShellPlugin]);
  expect(result.pluginPages.map(p => p.id)).toEqual(["notes","clock"]);
  expect(result.rejected).toEqual(["notes","conversation","skills","","duplicate","reserved","future"]);
});

it("routes only declared widgets and windows, filters events and disposes subscriptions across strict mounts", () => {
  const receive = vi.fn();
  function Provider({ children, subscribe }: PluginProviderProps) {
    useEffect(() => subscribe(["undo", "undo"], receive), [subscribe]);
    return children;
  }
  const {PluginHost,pluginPages} = createPluginHost([{...notes,Provider},clock]);
  const Panel = pluginPages[1].Panel;
  const view = render(<StrictMode><PluginHost label="main"><PluginSlot slot="welcome" /></PluginHost></StrictMode>);
  expect(view.container.textContent).toBe("便签时间");
  act(() => { reportActivity("turnCompleted"); reportActivity("undo"); });
  expect(receive).toHaveBeenCalledExactlyOnceWith("undo");
  view.rerender(<StrictMode><PluginHost label="main"><PluginSlot slot="conversationDock" /><Panel onClose={vi.fn()} /></PluginHost></StrictMode>);
  expect(view.container.textContent).toBe("速记时钟设置");
  view.rerender(<PluginHost label="notes-window">主工作台</PluginHost>);
  expect(view.container.textContent).toBe("独立笔记");
  act(() => reportActivity("undo"));
  expect(receive).toHaveBeenCalledTimes(1);
  view.rerender(<PluginHost label="unknown">主工作台</PluginHost>);
  expect(view.container.textContent).toBe("");
});

it("keeps delivering events if another subscriber throws or rejects", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const receive = vi.fn();
  const subscriptions = [
    watchActivity(["undo"], () => { throw new Error("private detail"); }),
    watchActivity(["undo"], async () => { throw new Error("private detail"); }),
    watchActivity(["undo"], receive),
  ];
  try {
    reportActivity("undo");
    await Promise.resolve();
    expect(receive).toHaveBeenCalledExactlyOnceWith("undo");
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private detail");
  } finally { subscriptions.forEach(stop => stop()); }
});

it("does not block the workspace or sibling widgets while a provider suspends", () => {
  const pending = new Promise<void>(() => {});
  const { PluginHost } = createPluginHost([{ ...notes, Provider: () => { throw pending; } }, clock]);
  const view = render(<PluginHost label="main">会话<PluginSlot slot="welcome" /></PluginHost>);
  expect(view.container.textContent).toBe("会话时间");
});

it.each(["初始化", "页面", "挂件"])("isolates %s failure without replacing the draft or sibling widget", failure => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  function fail(point: string) { if (failure === point && broken) throw new Error(point); }
  const Provider = ({ children }: PluginProviderProps) => {
    useEffect(() => fail("初始化"), []);
    return children;
  };
  const {PluginHost,pluginPages} = createPluginHost([{
    ...notes, Provider,
    page: {...notes.page, Panel: () => { fail("页面"); return <p>已恢复</p>; }},
    widgets: { welcome: () => { fail("挂件"); return <span>便签</span>; } },
  },clock]);
  const Panel = pluginPages[0].Panel;
  const onClose = vi.fn();
  function Workbench() {
    const [open,setOpen] = useState(false);
    return <><input aria-label="草稿" /><button onClick={() => setOpen(true)}>打开</button>
      <PluginSlot slot="welcome" />{open && <Panel onClose={onClose} />}</>;
  }
  render(<PluginHost label="main"><Workbench /></PluginHost>);
  const input = screen.getByLabelText("草稿") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "未发出的内容" } });
  const sibling = screen.getByText("时间");
  fireEvent.click(screen.getByText("打开"));
  if (failure === "挂件") {
    expect(screen.queryByText("便签")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  } else {
    expect(screen.getByRole("alert").textContent).toBe("插件暂时不可用");
    if (failure === "页面") expect(screen.getByText("便签")).toBeTruthy();
    fireEvent.click(screen.getByText("返回会话"));
    expect(onClose).toHaveBeenCalledOnce();
    broken = false;
    fireEvent.click(screen.getByText("重试"));
  }
  expect(screen.getByText("已恢复")).toBeTruthy();
  expect(screen.getByText("时间")).toBe(sibling);
  expect(screen.getByLabelText("草稿")).toBe(input);
  expect(input.value).toBe("未发出的内容");
});

it.each(["page", "window"])("retries a rejected %s loader only on demand", async surface => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const load = vi.fn(async () => ({ default: () => <span>加载成功</span> }))
    .mockRejectedValueOnce(new Error("load failed"));
  const entry = { load };
  const { PluginHost, pluginPages } = createPluginHost([{
    ...notes, page: { ...notes.page, Panel: entry }, window: { ...notes.window, View: entry },
  }, clock]);
  const Panel = pluginPages[0].Panel;
  const standalone = surface === "window";
  render(<StrictMode><PluginHost label={standalone ? "notes-window" : "main"}>
    <PluginSlot slot="welcome" /><Panel onClose={vi.fn()} />
  </PluginHost></StrictMode>);
  const retry = await screen.findByRole("button", { name: "重试" });
  expect(load).toHaveBeenCalledTimes(1);
  const sibling = screen.queryByText("时间");
  expect(!!sibling).toBe(!standalone);
  fireEvent.click(retry);
  await screen.findByText("加载成功");
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("时间")).toBe(sibling);
});

it("keeps a pending page load across re-renders and forwards the latest close handler", async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const load = vi.fn(async () => {
    await pending;
    return { default: ({ onClose }: PluginPageProps) => <button onClick={onClose}>完成</button> };
  });
  const { PluginHost, pluginPages } = createPluginHost([{ ...notes, page: { ...notes.page, Panel: { load } } }]);
  const Panel = pluginPages[0].Panel;
  const close = vi.fn();
  const view = render(<PluginHost label="main" />);
  expect(load).not.toHaveBeenCalled();
  view.rerender(<PluginHost label="main"><Panel onClose={vi.fn()} /></PluginHost>);
  view.rerender(<PluginHost label="main"><Panel onClose={close} /></PluginHost>);
  await act(async () => finish());
  fireEvent.click(screen.getByText("完成"));
  expect(load).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledOnce();
});

it("recovers a secondary window without mounting the workbench", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  const {PluginHost} = createPluginHost([{...notes,window:{label:"notes-window",View:() => {
    if (broken) throw new Error("window");
    return <span>独立笔记</span>;
  }}}]);
  render(<PluginHost label="notes-window">主工作台</PluginHost>);
  expect(screen.queryByText("主工作台")).toBeNull();
  expect(screen.getByText("关闭")).toBeTruthy();
  broken = false;
  fireEvent.click(screen.getByText("重试"));
  expect(screen.getByText("独立笔记")).toBeTruthy();
});
