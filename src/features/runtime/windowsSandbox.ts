import type { WindowsSandboxReadiness } from "../../generated/app-server/v2/WindowsSandboxReadiness";

export interface SandboxSetup {
  pending: boolean;
  error: string;
  detail?: string;
}

export function windowsSandboxSetupMessage(status: Exclude<WindowsSandboxReadiness, "ready">) {
  return status === "notConfigured"
    ? "请前往“设置 → 运行环境”，点击“使用管理员权限配置”。"
    : "Windows Sandbox 需要更新。请前往“设置 → 运行环境”，点击“使用管理员权限配置”。";
}

export function sandboxSetupFailure(reason: string | null): SandboxSetup {
  const detail = reason?.trim();
  if (!detail) return { pending: false, error: "沙箱配置未完成，请重试。" };
  let error: string;
  if (/registered Core owns these sandbox accounts|registered Core requires service-owned provisioning/i.test(detail)) {
    error = "沙箱账户由已注册的 Codex 管理，栖舟无法单独配置。请检查 Windows 更新后重启栖舟。";
  } else if (/orchestrator_helper_exit_nonzero/i.test(detail)) {
    error = "沙箱配置程序异常退出，未返回具体原因。请检查 Windows 更新后重启栖舟。";
  } else if (/app runtime provisioning service is unavailable/i.test(detail)) {
    error = "沙箱配置服务不可用。请确认使用的是与当前内核配套的安装包。";
  } else if (/orchestrator_helper_launch_canceled/i.test(detail)) {
    error = "已取消管理员授权，沙箱未配置。";
  } else if (/^[\u4e00-\u9fff]/.test(detail)) {
    return { pending: false, error: detail };
  } else {
    error = "沙箱配置失败，请展开查看错误详情。";
  }
  return { pending: false, error, detail };
}
