import type { ApprovalsReviewer } from "../../generated/app-server/v2/ApprovalsReviewer";
import type { ThreadSettings } from "../../generated/app-server/v2/ThreadSettings";
import type { ThreadStartResponse } from "../../generated/app-server/v2/ThreadStartResponse";

export type PermissionMode = typeof PERMISSION_MODES[number]["id"];
export type ApprovalReviewerMode = Extract<ApprovalsReviewer, "user" | "auto_review">;

export const DEFAULT_PERMISSION_MODE: PermissionMode = "full";
export const DEFAULT_APPROVAL_REVIEWER: ApprovalReviewerMode = "user";

export const PERMISSION_MODES = [
  {
    id: "read",
    label: "只读",
    description: "读取项目；写入或扩大访问时请求批准",
    approvalPolicy: "on-request",
    permissions: ":read-only",
  },
  {
    id: "workspace",
    label: "工作区写入",
    description: "可修改当前项目；项目外操作请求批准",
    approvalPolicy: "on-request",
    permissions: ":workspace",
  },
  {
    id: "full",
    label: "完全访问",
    description: "访问本机文件和网络，不再请求批准",
    approvalPolicy: "never",
    permissions: ":danger-full-access",
  },
] as const;

export function getPermissionMode(id: PermissionMode) {
  return PERMISSION_MODES.find((mode) => mode.id === id)!;
}

export function permissionParams(mode: PermissionMode, reviewer: ApprovalsReviewer) {
  const { permissions, approvalPolicy } = getPermissionMode(mode);
  const approvalsReviewer: ApprovalsReviewer = mode === "full" ? "user" : reviewer;
  return { permissions, approvalPolicy, approvalsReviewer };
}

export type ThreadPermissions = Pick<ThreadSettings, "approvalPolicy" | "approvalsReviewer" | "activePermissionProfile" | "sandboxPolicy">;

export function threadPermissions(response: Pick<ThreadStartResponse,
  "sandbox" | "approvalPolicy" | "approvalsReviewer" | "activePermissionProfile">): ThreadPermissions {
  const { sandbox, approvalPolicy, approvalsReviewer, activePermissionProfile } = response;
  return { sandboxPolicy: sandbox, approvalPolicy, approvalsReviewer, activePermissionProfile };
}
