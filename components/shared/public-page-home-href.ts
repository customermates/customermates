import type { AppMode } from "@/core/config/environment";

import { CLOUD_ORIGIN } from "@/core/config/brand";

export function publicPageHomeHref(appMode: AppMode): string | undefined {
  return appMode === "self-hosted" ? undefined : CLOUD_ORIGIN;
}
