// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { useState, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { SkillManagementPage as Page } from "./SkillManagementPage";
import { SkillPicker } from "./SkillPicker";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
beforeEach(() => { vi.mocked(invoke).mockResolvedValue({}); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const path = "C:/cs-home/skills/project-management-docs/SKILL.md";
function SkillManagementPage({ onChanged, ...props }: Omit<ComponentProps<typeof Page>, "onChanged" | "revision"> & { onChanged?: () => void }) {
  const [revision, setRevision] = useState(0);
  return <Page {...props} revision={revision} onChanged={() => { onChanged?.(); setRevision(value => value + 1); }} />;
}

function metadata(displayName: string, shortDescription = `已安装的${displayName}技能`) {
  return { displayName, shortDescription, iconSmallUrl: null, iconLargeUrl: null };
}
const skill = (overrides: Partial<SkillMetadata> = {}): SkillMetadata => ({
  name: "project-management-docs", path, description: "项目文档管理", enabled: false,
  interface: metadata("项目文档管理"),
  scope: "user", pluginId: null,
  ...overrides,
});
const defaults = () => ({
  codexHome: "C:/cs-home", onClose: vi.fn(),
  loadSkills: vi.fn(async (): Promise<SkillMetadata[]> => []),
  setEnabled: vi.fn(async (_path: string, enabled: boolean) => enabled),
});
const titles = () => Array.from(screen.getByRole("region", { name: "栖舟内置" }).querySelectorAll("strong"), (node) => node.textContent);
const installButton = () => within(screen.getByText("项目文档管理").closest("article")!).getByRole("button", { name: "安装项目文档管理" });

it("finds enabled skills by the displayed title, summary or ID and submits the original identity", async () => {
  const docs = skill({ enabled: true, description: "维护 AGENTS.md", interface: {
    displayName: "项目文档管理", shortDescription: "核对交接资料", iconSmallUrl: null, iconLargeUrl: null,
  } });
  const credentials = skill({ name: "local-credential-memory", path: "C:/fixture/credentials/SKILL.md",
    enabled: true, description: "复用本机凭证", interface: {
      displayName: "凭证管理", shortDescription: "独立明文文件", iconSmallUrl: null, iconLargeUrl: null,
    } });
  const disabled = { ...docs, enabled: false, path: "C:/other/SKILL.md" };
  const onToggle = vi.fn();
  render(<SkillPicker codexHome="C:/cs-home" selected={[]} revision={0} loadSkills={async () => [docs, credentials, disabled]}
    onToggle={onToggle} onClose={vi.fn()} />);
  await screen.findByText("凭证管理");
  const input = screen.getByRole("textbox");
  for (const query of [" 项目文档管理 ", "交接资料", "PROJECT-MANAGEMENT-DOCS", "agents.md"]) {
    fireEvent.change(input, { target: { value: query } });
    expect(screen.getAllByText("项目文档管理")).toHaveLength(1);
    expect(screen.queryByText("凭证管理")).toBeNull();
  }
  fireEvent.change(input, { target: { value: "凭证管理" } });
  fireEvent.click(screen.getByText("凭证管理"));
  expect(onToggle).toHaveBeenCalledWith({ name: credentials.name, path: credentials.path });
});

it("shows the installed skill in both views and searches by its update target without claiming new capabilities", async () => {
  const props = defaults();
  const old = skill({ name: "image-gen", enabled: true, path: String.raw`\\?\C:\cs-home\skills\image-gen\SKILL.md`,
    interface: metadata("Image Gen - Tuzi", "旧渠道生图") });
  props.loadSkills.mockResolvedValue([old]);
  vi.mocked(invoke).mockResolvedValue({ "image-gen": { state: "untracked", installed: "a", bundled: "b" } });
  const view = render(<SkillManagementPage {...props} readSkillContent={async () => "旧版"} />);
  await screen.findByText("Image Gen - Tuzi");
  expect(screen.queryByText(/通过自选渠道/)).toBeNull();
  screen.getByRole("button", { name: "更新为通用生图" });
  fireEvent.click(screen.getByText("Image Gen - Tuzi"));
  expect((await screen.findByRole("dialog")).textContent).toContain("旧渠道生图");
  view.unmount();
  render(<SkillPicker {...props} revision={0} selected={[]} onToggle={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "通用生图" } });
  await screen.findByText("Image Gen - Tuzi");
});

it("installs credential instructions disabled in a stable slot and keeps the plaintext notice in details", async () => {
  const props = defaults();
  const credentialPath = "C:/cs-home/skills/local-credential-memory/SKILL.md";
  let installed = false;
  props.loadSkills.mockImplementation(async () => installed ? [skill({ name: "local-credential-memory", path: credentialPath, interface: metadata("凭证管理") })] : []);
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "builtin_skill_updates") return {};
    installed = command === "install_builtin_credentials";
    return credentialPath;
  });
  render(<SkillManagementPage {...props} readSkillContent={async () => "# Credentials"} />);
  const initial = titles();
  fireEvent.click(within(screen.getByText("凭证管理").closest("article")!).getByRole("button", { name: "安装凭证管理" }));
  const toggle = await screen.findByRole("switch", { name: "local-credential-memory 启用状态" });
  expect(invoke).toHaveBeenCalledWith("install_builtin_credentials");
  expect(props.setEnabled).toHaveBeenCalledWith(credentialPath, false);
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(titles()).toEqual(initial);
  fireEvent.click(screen.getByText("凭证管理"));
  expect((await screen.findByRole("dialog")).textContent).toContain("明文凭证文件");
});

it.each([
  ["project-management-docs", "项目文档管理", "install_builtin_project_docs"],
  ["project-doc-audit", "项目文档质量治理规范", "install_builtin_project_doc_audit"],
])("keeps %s in a stable slot across installation, toggling and uninstall", async (name, title, commandName) => {
  const props = defaults();
  const installedPath = `${props.codexHome}/skills/${name}/SKILL.md`;
  let installed = false;
  let enabled = false;
  props.loadSkills.mockImplementation(async () => installed ? [skill({ name, path: installedPath, interface: metadata(title), enabled })] : []);
  props.setEnabled.mockImplementation(async (_path, next) => { enabled = next; return next; });
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "builtin_skill_updates") return {};
    installed = command === commandName;
    return installedPath;
  });
  render(<SkillManagementPage {...props} />);
  await waitFor(() => expect(props.loadSkills).toHaveBeenCalled());
  const initial = titles();
  expect(initial).toEqual(["通用生图", "高德地图", "项目文档管理", "项目文档质量治理规范", "凭证管理"]);
  fireEvent.click(screen.getByRole("button", { name: `安装${title}` }));
  const toggle = await screen.findByRole("switch", { name: `${name} 启用状态` });
  expect(invoke).toHaveBeenCalledWith(commandName);
  expect(props.setEnabled).toHaveBeenCalledWith(installedPath, false);
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(titles()).toEqual(initial);
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
  expect(titles()).toEqual(initial);
  fireEvent.click(screen.getByRole("button", { name: `卸载${title}` }));
  await screen.findByRole("button", { name: `安装${title}` });
  expect(invoke).toHaveBeenCalledWith("uninstall_local_skill", { path: installedPath });
  expect(titles()).toEqual(initial);
});

it.each([true, false])("updates at the same path without resetting enabled=%s", async (enabled) => {
  const props = defaults();
  const onChanged = vi.fn();
  props.loadSkills.mockResolvedValue([skill({ enabled })]);
  const expected = { state: "available", installed: "old", bundled: "new" };
  vi.mocked(invoke).mockResolvedValueOnce({ "project-management-docs": expected })
    .mockResolvedValueOnce(undefined).mockResolvedValue({ "project-management-docs": { state: "current" } });
  render(<SkillManagementPage {...props} onChanged={onChanged} />);
  fireEvent.click(await screen.findByRole("button", { name: "更新项目文档管理" }));
  await screen.findByText("已更新");
  expect(invoke).toHaveBeenCalledWith("update_builtin_skill", { codexHome: props.codexHome, name: "project-management-docs", expected });
  expect(props.setEnabled).not.toHaveBeenCalled();
  await waitFor(() => expect(props.loadSkills).toHaveBeenCalledTimes(2));
  expect(onChanged).toHaveBeenCalledOnce();
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe(String(enabled));
});

it("requires legacy confirmation and rechecks after a rejected update", async () => {
  const props = defaults();
  props.loadSkills.mockResolvedValue([skill()]);
  vi.mocked(invoke).mockResolvedValueOnce({ "project-management-docs": { state: "untracked", installed: "old", bundled: "new" } })
    .mockRejectedValueOnce(new Error("内容已变化")).mockResolvedValue({ "project-management-docs": { state: "modified" } });
  render(<SkillManagementPage {...props} />);
  const button = await screen.findByRole("button", { name: "更新项目文档管理" });
  fireEvent.click(button);
  fireEvent.click(within(screen.getByRole("dialog")).getByText("取消"));
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  fireEvent.click(within(screen.getByRole("dialog")).getByText("备份并更新"));
  expect((await screen.findByRole("alert")).textContent).toContain("内容已变化");
  await screen.findByText("本地已修改");
  expect(screen.queryByRole("button", { name: "更新项目文档管理" })).toBeNull();
  expect(props.setEnabled).not.toHaveBeenCalled();
});

it.each(["reject", "policy"])("reports an unsuccessful default disable: %s", async (failure) => {
  const props = defaults();
  vi.mocked(invoke).mockResolvedValue(path);
  if (failure === "reject") props.setEnabled.mockRejectedValue(new Error("write failed"));
  else props.setEnabled.mockResolvedValue(true);
  render(<SkillManagementPage {...props} />);
  fireEvent.click(installButton());
  expect((await screen.findByRole("alert")).textContent).toContain(failure === "reject" ? "默认关闭失败" : "有效状态仍为启用");
  await waitFor(() => expect(props.loadSkills).toHaveBeenCalledTimes(2));
});

it.each(["reject", "policy"])("shows detail toggle failures in the modal and clears them on retry: %s", async (failure) => {
  const props = defaults();
  let enabled = false;
  props.loadSkills.mockImplementation(async () => [skill({ enabled })]);
  if (failure === "reject") props.setEnabled.mockRejectedValueOnce(new Error("write failed"));
  else props.setEnabled.mockResolvedValueOnce(false);
  props.setEnabled.mockImplementation(async (_path, next) => { enabled = next; return next; });
  render(<SkillManagementPage {...props} readSkillContent={async () => "# Skill"} />);
  await screen.findByRole("switch");
  fireEvent.click(screen.getByText("项目文档管理"));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("switch"));
  expect((await within(dialog).findByRole("alert")).textContent).toContain(failure === "reject" ? "write failed" : "上层策略限制");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole("switch"));
  await waitFor(() => expect(within(dialog).getByRole("switch").getAttribute("aria-checked")).toBe("true"));
  expect(within(dialog).queryByRole("alert")).toBeNull();
});

it("does not treat a same-name skill outside the CS user directory as bundled", async () => {
  const props = defaults();
  props.loadSkills.mockResolvedValue([
    skill({ path: "C:/official/skills/project-management-docs/SKILL.md" }),
    skill({ name: "amap", path: "C:\\CS-home\\skills\\amap\\SKILL.md", interface: metadata("高德地图") }),
    skill({ name: "nested", path: "C:/cs-home/skills/tools/nested/SKILL.md" }),
    skill({ name: "system", path: "C:/cs-home/skills/.system/SKILL.md" }),
    skill({ name: "policy", path: "C:/cs-home/skills/policy/SKILL.md", scope: "admin" }),
  ]);
  render(<SkillManagementPage {...props} />);
  const personal = await screen.findByRole("region", { name: "个人" });
  expect(within(personal).queryByRole("button", { name: /^卸载/ })).toBeNull();
  expect(screen.getAllByRole("button", { name: /^卸载/ })).toEqual([screen.getByRole("button", { name: "卸载高德地图" })]);
  expect(titles()).toEqual(["通用生图", "高德地图", "项目文档管理", "项目文档质量治理规范", "凭证管理"]);
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "信息漂移" } });
  expect(titles()).toEqual(["项目文档质量治理规范"]);
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "测量距离" } });
  expect(titles()).toEqual(["高德地图"]);
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "project-management-docs" } });
  expect(titles()).toEqual(["项目文档管理"]);
});
