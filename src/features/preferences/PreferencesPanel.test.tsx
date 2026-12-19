// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { check } from "@tauri-apps/plugin-updater";
import { invoke, Resource } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { ProviderSettings } from "../models/types";
import { RuntimeLogStore } from "../runtime/runtimeLogStore";
import { RuntimeNoticeStore } from "../runtime/runtimeNoticeStore";
import { useUpdateNotice } from "./useUpdateNotice";
import { PreferencesPanel as Panel } from "./PreferencesPanel";
import bundleConfig from "../../../src-tauri/tauri.conf.json";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  invoke: vi.fn(async () => undefined),
  Channel: class {},
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => undefined) }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.mocked(check).mockReset();
  vi.restoreAllMocks();
  vi.mocked(invoke).mockReset();
  vi.clearAllMocks();
});

const providerSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: "openai-1",
  channels: [{
    id: "openai-1",
    vendor: "openai",
    name: "OpenAI 官方",
    baseUrl: "https://api.openai.com/v1",
    catalog: { kind: "vendorDefault" },
    conversation: { modelId: "gpt-test", reasoningEffort: null, reasoningSummary: null, verbosity: null, serviceTier: "default" },
  }],
};

function PreferencesPanel({ hidden, ...props }: Omit<React.ComponentProps<typeof Panel>, "updates"> & { hidden?: boolean }) {
  const updates = useUpdateNotice();
  return hidden ? null : <Panel {...props} updates={updates} />;
}

function offer() {
  const close = vi.fn();
  vi.mocked(check).mockResolvedValue({ rid: 4, close, version: "1.2.3", body: "请先备份。", date: "2026-12-19" } as unknown as Awaited<ReturnType<typeof check>>);
  return close;
}

function panelProps() {
  return {
    settings: { customInstructions: "", theme: "dark" as const, contentWidth: "standard" as const, smartTitles: true, uiAnimations: true },
    providerSettings,
    onSaveProviderSettings: vi.fn(async () => undefined),
    codexHome: "C:\\Users\\example\\.codex-shell",
    codexHomeDisabled: false,
    hasQueuedTurns: false,
    acquireRuntimeChange: vi.fn(() => vi.fn()),
    workspace: { rootPath: "C:/work", rootPaths: ["C:/work"], path: "C:/work/2026-12-16", custom: false, error: null },
    onWorkspaceChange: vi.fn(),
    windowsSandboxReadiness: "notConfigured" as const,
    noticeStore: new RuntimeNoticeStore(),
    logStore: new RuntimeLogStore(),
    onSetupWindowsSandbox: vi.fn(async () => true),
    onChangeHome: vi.fn(async () => undefined),
    onClose: vi.fn(),
  };
}

describe("PreferencesPanel", () => {
  it("keeps a pending channel save in view and allows retrying a committed change", async () => {
    let fail!: () => void;
    const props = panelProps();
    props.onSaveProviderSettings.mockImplementationOnce(() => new Promise<undefined>((_, reject) => {
      fail = () => reject(new Error("同步失败"));
    }));
    const view = render(<PreferencesPanel {...props} initialSection="providers" onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "编辑 OpenAI 官方" }));
    fireEvent.click(screen.getByText("保存渠道"));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    fireEvent.click(screen.getByText("外观"));
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByText("编辑渠道")).toBeTruthy();
    await act(async () => fail());
    expect(screen.getByRole("alert").textContent).toBe("同步失败");
    view.rerender(<PreferencesPanel {...props} initialSection="providers" providerSyncError="同步失败" onSave={vi.fn()} />);
    fireEvent.click(screen.getByText("取消"));
    expect(screen.queryByText("当前")).toBeNull();
    expect(screen.getByText("待同步")).toBeTruthy();
    fireEvent.click(screen.getByText("重试同步"));
    expect(props.onSaveProviderSettings).toHaveBeenLastCalledWith(providerSettings, false, undefined);
  });

  it("does not close a replacement settings window when a previous save resolves", async () => {
    let finish!: () => void;
    const props = panelProps();
    const view = render(<PreferencesPanel {...props} onSave={() => new Promise<void>(resolve => { finish = resolve; })} />);
    fireEvent.click(screen.getByText("保存"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).not.toHaveBeenCalled();
    view.unmount();
    render(<PreferencesPanel {...props} initialSection="appearance" onSave={vi.fn()} />);
    await act(async () => finish());
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("保存"));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
  });

  it("does not carry a failed draft save into another section", async () => {
    render(<PreferencesPanel {...panelProps()} onSave={async () => { throw new Error("写入失败"); }} />);
    fireEvent.click(screen.getByText("保存"));
    expect(await screen.findByText("写入失败")).toBeTruthy();
    fireEvent.click(screen.getByText("外观"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an offline workspace and keeps recovery available without opening the missing folder", () => {
    const workspace = { rootPath: "D:/offline", rootPaths: ["C:/work", "D:/offline"], path: null, custom: true, error: "工作目录不可用" };
    render(<PreferencesPanel {...panelProps()} workspace={workspace} initialSection="runtime" onSave={vi.fn()} />);
    const section = screen.getByRole("region", { name: "普通对话工作目录" });
    expect(section.textContent).toContain("D:/offline");
    expect(section.textContent).toContain("工作目录不可用");
    expect(Array.from(section.querySelectorAll("button"), el => [el.textContent, el.disabled])).toEqual([
      ["恢复默认", false], ["打开目录", true], ["更改位置", false],
    ]);
  });

  it("keeps the pet page out of application settings", () => {
    render(<PreferencesPanel {...panelProps()} onSave={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "桌宠" })).toBeNull();
  });

  it("shows only the project repository link and opens it using the native opener", async () => {
    render(<PreferencesPanel {...panelProps()} initialSection="about" onSave={async () => undefined} />);
    expect(screen.getByRole("heading", { name: "关于栖舟" })).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.click(screen.getByRole("link", { name: "项目仓库" }));
    const repository = "https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou";
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(repository));
    expect(screen.getByRole("link", { name: "项目仓库" }).getAttribute("href")).toBe(repository);
    expect(bundleConfig.plugins.updater.endpoints).toEqual([`${repository}/releases/latest/download/latest.json`]);
  });

  it("shows a quiet update notice and clears it when a manual check finds no update", async () => {
    offer();
    render(<PreferencesPanel {...panelProps()} initialSection="about" onSave={vi.fn()} />);
    fireEvent.click(screen.getByText("检查更新"));
    await screen.findByText("新版本 v1.2.3");
    expect(screen.getByText("请先备份。")).toBeTruthy();
    expect(screen.getByRole("link", { name: "完整说明" }).getAttribute("href")).toMatch(/\/releases\/tag\/v1\.2\.3$/);
    expect(screen.getByRole("button", { name: "关于 新版" })).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
    vi.mocked(check).mockResolvedValueOnce(null);
    fireEvent.click(screen.getByText("检查更新"));
    await screen.findByText("已是最新版本");
    expect(screen.queryByText("下载更新")).toBeNull();
  });
  it.each([
    ['error sending request for url (https://github.com/example/latest.json)', true],
    [new Error('operation timed out'), true],
    ['dns error: failed to lookup address', true],
    ['Signature verification failed', false],
    ['Access is denied. (os error 5)', false],
    ['Could not fetch a valid release JSON from the remote', false],
  ])("explains update connection failures without mislabeling other errors: %s", async (error, network) => {
    vi.mocked(check).mockRejectedValueOnce(error);
    render(<PreferencesPanel {...panelProps()} initialSection="about" onSave={async () => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.includes("代理/VPN")).toBe(network);
    if (!network) expect(alert.textContent).toBe(String(error));
    vi.mocked(check).mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    await screen.findByText("已是最新版本");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains network failure during installer download", async () => {
    vi.mocked(invoke).mockImplementation(async (method) => {
      if (method === "download_update") throw new Error("error sending request for url (https://github.com/example/setup.exe)");
    });
    const close = offer();
    render(<PreferencesPanel {...panelProps()} initialSection="about" onSave={vi.fn()} />);
    fireEvent.click(screen.getByText("检查更新"));
    fireEvent.click(await screen.findByText("下载更新"));
    expect((await screen.findByRole("alert")).textContent).toContain("代理/VPN");
    expect(invoke).toHaveBeenCalledWith("download_update", { rid: 4, onProgress: expect.anything() });
    expect(close).toHaveBeenCalledTimes(2);
    expect((screen.getByRole("button", { name: "检查更新" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it.each(["busy", "queued", "sandbox", "closed", "failed", "success"])("guards installation after download: %s", async (scenario) => {
    const props = { ...panelProps(), onSave: vi.fn(), initialSection: "about" as const };
    const release = vi.fn();
    props.acquireRuntimeChange.mockReturnValue(release);
    const close = offer();
    const dispose = vi.spyOn(Resource.prototype, "close").mockResolvedValue(undefined);
    if (scenario === "failed") {
      dispose.mockRejectedValueOnce(new Error("resource already closed"));
      vi.spyOn(console, "warn").mockImplementation(() => {});
    }
    let finish!: (rid: number) => void;
    vi.mocked(invoke).mockImplementation(async (method) => {
      if (method === "download_update") return new Promise<number>((resolve) => { finish = resolve; });
      if (method === "install_update" && scenario === "failed") throw new Error("安装器启动失败");
    });
    const view = render(<PreferencesPanel {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    fireEvent.click(await screen.findByText("下载更新"));
    await waitFor(() => expect(finish).toBeDefined());
    expect(props.acquireRuntimeChange).not.toHaveBeenCalled();
    if (scenario === "closed") view.rerender(<PreferencesPanel {...props} hidden />);
    else view.rerender(<PreferencesPanel {...props} codexHomeDisabled={scenario === "busy"} hasQueuedTurns={scenario === "queued"} sandboxSetup={{ pending: scenario === "sandbox", error: "" }} />);
    await act(async () => finish(7));
    expect(close).toHaveBeenCalledTimes(2);
    expect(dispose).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalledWith("install_update", expect.anything());
    if (scenario === "closed") view.rerender(<PreferencesPanel {...props} />);
    const restart = screen.getByRole("button", { name: "重启更新" }) as HTMLButtonElement;
    if (scenario === "success" || scenario === "failed") {
      fireEvent.click(restart);
      await waitFor(() => expect(dispose).toHaveBeenCalledOnce());
      expect(invoke).toHaveBeenCalledWith("install_update", { rid: 7 });
      expect(release).toHaveBeenCalledOnce();
      if (scenario === "failed") expect(screen.getByRole("alert").textContent).toContain("安装器启动失败");
    } else {
      expect(props.acquireRuntimeChange).not.toHaveBeenCalled();
      expect(invoke).not.toHaveBeenCalledWith("install_update", expect.anything());
      expect(restart.disabled).toBe(scenario !== "closed");
      view.unmount();
      expect(dispose).toHaveBeenCalledOnce();
    }
  });
  it("keeps the default dialog with only a close control and supports channel editing", () => {
    const props = panelProps();
    render(<PreferencesPanel {...props} initialSection="providers" onSave={async () => undefined} />);
    expect(screen.getByRole("dialog").className).toBe("preferences-modal");
    expect(screen.queryByRole("button", { name: /最大化设置|最小化设置|还原设置窗口|恢复设置/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "编辑 OpenAI 官方" }));
    fireEvent.change(screen.getByLabelText("名称"), { target: { value: "未保存渠道" } });
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("未保存渠道");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByRole("button", { name: "编辑 OpenAI 官方" })).toBeTruthy();
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("keeps general settings limited to personalization and appearance", async () => {
    const onSave = vi.fn(async () => undefined);
    render(<PreferencesPanel {...panelProps()} onSave={onSave} />);

    expect(screen.getByRole("button", { name: "个性化" })).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "智能命名" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "外观" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "运行环境" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "诊断" })).toBeTruthy();
    expect(screen.queryByText("Base URL")).toBeNull();

    fireEvent.change(screen.getByPlaceholderText(/回答时优先给出结论/), {
      target: { value: "  先给结论  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      customInstructions: "先给结论",
      smartTitles: false,
      uiAnimations: true,
      theme: "dark",
    }));
  });

  it("keeps focus in the prompt textarea while its draft rerenders", () => {
    const props = panelProps();
    render(<PreferencesPanel {...props} onSave={async () => undefined} />);
    const textarea = screen.getByPlaceholderText(/回答时优先给出结论/) as HTMLTextAreaElement;
    textarea.focus();
    fireEvent.change(textarea, { target: { value: "第一段" } });
    expect(document.activeElement).toBe(textarea);
    fireEvent.change(textarea, { target: { value: "第一段\n第二段" } });
    expect(document.activeElement).toBe(textarea);
  });

  it("saves interface animations independently of the theme and title setting", async () => {
    const onSave = vi.fn(async () => undefined);
    render(<PreferencesPanel {...panelProps()} onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: "外观" }));
    expect(screen.queryByText("预览宽度")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /浅色/ }));
    expect((screen.getByRole("radio", { name: /浅色/ }) as HTMLInputElement).checked).toBe(true);
    const animations = screen.getByRole("switch", { name: "界面动画" });
    expect(animations.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(animations);
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      theme: "light", uiAnimations: false, smartTitles: true, customInstructions: "",
    }));
  });

  it("moves runtime configuration and diagnostics into dedicated sections", () => {
    const props = panelProps();
    render(<PreferencesPanel {...props} onSave={async () => undefined} />);

    fireEvent.click(screen.getByRole("button", { name: "运行环境" }));
    expect(screen.getByText("Windows Sandbox")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    expect(screen.getByText("数据存储")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "使用管理员权限配置" }));
    expect(props.onSetupWindowsSandbox).toHaveBeenCalledWith("elevated");

    fireEvent.click(screen.getByRole("button", { name: "诊断" }));
    expect(screen.getByText("运行提示")).toBeTruthy();
    expect(screen.getByRole("region", { name: "app-server 实时日志" })).toBeTruthy();
  });

  it("checks for updates from About", async () => {
    render(<PreferencesPanel {...panelProps()} onSave={async () => undefined} />);

    fireEvent.click(screen.getByRole("button", { name: "关于" }));
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));

    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(await screen.findByText("已是最新版本")).toBeTruthy();
  });

  it("limits model channels to their own section without a shared save button", () => {
    render(<PreferencesPanel {...panelProps()} initialSection="providers" onSave={async () => undefined} />);

    expect(screen.getByRole("button", { name: "模型渠道" }).classList.contains("active")).toBe(true);
    expect(screen.getByText("OpenAI")).toBeTruthy();
    expect(screen.getByText("DeepSeek")).toBeTruthy();
    expect(screen.getByText("OpenAI 官方")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    expect(screen.getByRole("button", { name: "关闭设置" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "关闭" })).toBeNull();
  });

  it("opens directly on the requested section", () => {
    render(<PreferencesPanel {...panelProps()} initialSection="diagnostics" onSave={async () => undefined} />);

    expect(screen.getByRole("button", { name: "诊断" }).classList.contains("active")).toBe(true);
    expect(screen.getByRole("region", { name: "app-server 实时日志" })).toBeTruthy();
  });
});

it("shows sandbox progress and a retryable failure inside runtime settings", () => {
  const props = panelProps();
  const view = render(<PreferencesPanel {...props} onSave={vi.fn()} initialSection="runtime" sandboxSetup={{pending:true,error:""}} />);
  expect((screen.getByRole("button", {name:"正在配置…"}) as HTMLButtonElement).disabled).toBe(true);
  view.rerender(<PreferencesPanel {...props} onSave={vi.fn()} initialSection="runtime" sandboxSetup={{pending:false,error:"沙箱配置服务不可用"}} />);
  expect(screen.getByRole("alert").textContent).toContain("沙箱配置服务不可用");
  fireEvent.click(screen.getByRole("button", {name:"重新配置"}));
  expect(props.onSetupWindowsSandbox).toHaveBeenCalledWith("elevated");
  view.rerender(<PreferencesPanel {...props} onSave={vi.fn()} initialSection="runtime" windowsSandboxReadiness="ready" sandboxSetup={{pending:false,error:"旧错误"}} />);
  expect(screen.getByText("已就绪")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(/管理员权限|重新配置/)).toBeNull();
});
