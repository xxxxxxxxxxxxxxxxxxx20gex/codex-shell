import { expect, it } from "vitest";
import { DEFAULT_PERMISSION_MODE, permissionParams } from "./permissionModes";

it("keeps full access as the new draft default without automatic approvals", () => {
  expect(permissionParams(DEFAULT_PERMISSION_MODE, "auto_review")).toEqual({
    permissions: ":danger-full-access", approvalPolicy: "never", approvalsReviewer: "user",
  });
});

it.each([["read", ":read-only"], ["workspace", ":workspace"]] as const)("uses the native %s profile independently of review routing", (mode, permissions) => {
  expect(permissionParams(mode, "auto_review")).toEqual({ permissions, approvalPolicy: "on-request", approvalsReviewer: "auto_review" });
});
