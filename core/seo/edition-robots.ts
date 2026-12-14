import type { Metadata } from "next";
import type { AppMode } from "@/core/config/environment";

import { env } from "@/env";

export const SELF_HOSTED_ROBOTS = { follow: false, index: false } as const satisfies Metadata["robots"];

export function editionRobotsMetadata(appMode: AppMode = env.APP_MODE): Pick<Metadata, "robots"> {
  return appMode === "self-hosted" ? { robots: SELF_HOSTED_ROBOTS } : {};
}
