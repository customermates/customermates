import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import { env } from "@/env";
import { fail } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

export function workspaceSetupUnavailability(): "selfHosted" | "demo" | null {
  if (env.APP_MODE === "self-hosted") return "selfHosted";
  if (env.APP_MODE === "demo") return "demo";
  return null;
}

export async function workspaceSetupRefusal(entitlements: Pick<EntitlementService, "require">) {
  if (workspaceSetupUnavailability()) return fail(CustomErrorCode.workspaceSetupUnavailable);
  return entitlements.require("agentChat");
}
