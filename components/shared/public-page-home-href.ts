import type { AppMode } from "@/core/config/environment";

import { CLOUD_ORIGIN } from "@/features/onboarding-templates/cloud-signup-url";

export function publicPageHomeHref(appMode: AppMode): string | undefined {
  return appMode === "self-hosted" ? undefined : CLOUD_ORIGIN;
}
