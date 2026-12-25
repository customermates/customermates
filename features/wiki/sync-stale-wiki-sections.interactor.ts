import type { SyncStaleWikiSectionsRepo } from "./sync-stale-wiki-sections.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { isBusyDatabaseError } from "@/core/errors/prisma-client-error";
import { MINUTE_MS } from "@/core/utils/date";

const WIKI_SECTION_CRON_PAGE_BUDGET = 5000;
const WIKI_SECTION_CRON_BATCH_PAGES = 200;
const WIKI_SECTION_CRON_TIME_BUDGET_MS = 2 * MINUTE_MS;
const VANISHED_ROW_CODES = new Set(["P2003", "P2025"]);

function vanishedRow(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && VANISHED_ROW_CODES.has(code);
}

@SystemInteractor
export class SyncStaleWikiSectionsInteractor {
  constructor(private repo: SyncStaleWikiSectionsRepo) {}

  async invoke(
    args: { pageBudget?: number; batchPages?: number; timeBudgetMs?: number } = {},
  ): Promise<{ synced: number; companies: number; remaining: boolean }> {
    const batchPages = args.batchPages ?? WIKI_SECTION_CRON_BATCH_PAGES;
    const deadline = Date.now() + (args.timeBudgetMs ?? WIKI_SECTION_CRON_TIME_BUDGET_MS);
    let budget = args.pageBudget ?? WIKI_SECTION_CRON_PAGE_BUDGET;
    let synced = 0;
    let companies = 0;
    let remaining = false;

    const companyIds = await this.repo.findCompaniesWithStaleSectionsUnscoped(budget + 1);
    for (const companyId of companyIds) {
      if (budget <= 0 || Date.now() >= deadline) {
        remaining = true;
        break;
      }
      companies += 1;
      let companyRemaining = true;
      try {
        while (companyRemaining && budget > 0 && Date.now() < deadline) {
          const limit = Math.min(batchPages, budget);
          const result = await this.repo.syncStaleSectionsUnscoped(companyId, limit);
          synced += result.synced;
          budget -= limit;
          companyRemaining = result.remaining;
        }
      } catch (error) {
        if (!isBusyDatabaseError(error) && !vanishedRow(error)) throw error;
      }
      if (companyRemaining) remaining = true;
    }

    return { synced, companies, remaining };
  }
}
