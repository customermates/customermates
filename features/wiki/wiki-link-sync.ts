import type { WikiGraphRepo } from "./wiki-graph.repo";

import * as ErrorReporter from "@/core/observability/server";
import { env } from "@/env";

export const WIKI_LINK_SYNC_BATCH_PAGES = 100;
export const WIKI_LINK_SYNC_MAX_BATCHES = 5;

export async function syncWikiLinksBestEffort(repo: WikiGraphRepo, batches: number): Promise<boolean> {
  let remaining = true;
  try {
    for (let batch = 0; batch < batches && remaining; batch += 1) {
      const result = await repo.syncStaleLinks({ baseUrl: env.BASE_URL, limit: WIKI_LINK_SYNC_BATCH_PAGES });
      remaining = result.remaining;
      if (result.busy) break;
    }
  } catch (error) {
    ErrorReporter.captureException(error, { tags: { kind: "wiki-link-sync" } });
  }
  return remaining;
}
