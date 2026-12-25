import type { MessagingService } from "../messaging.service";
import type { RefreshConnectedAccountStatusesRepo } from "./refresh-connected-account-statuses.repo";

import * as ErrorReporter from "@/core/observability/server";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { MINUTE_MS } from "@/core/utils/date";
import { deriveAccountConnection } from "../account-connection";
import { isUnipileRateLimit, isUnipileTransientError } from "../messaging.service";

const STATUS_REFRESH_INTERVAL_MS = 15 * MINUTE_MS;
const STATUS_REFRESH_BATCH_SIZE = 100;

@SystemInteractor
export class RefreshConnectedAccountStatusesInteractor {
  constructor(
    private repo: RefreshConnectedAccountStatusesRepo,
    private messagingService: MessagingService,
  ) {}

  async invoke(): Promise<{ refreshed: number; failed: number }> {
    const accounts = await this.repo.findAccountsNeedingStatusRefreshUnscoped(
      new Date(Date.now() - STATUS_REFRESH_INTERVAL_MS),
      STATUS_REFRESH_BATCH_SIZE,
    );
    let refreshed = 0;
    let failed = 0;

    for (const account of accounts) {
      const checkedAt = new Date();
      try {
        const snapshot = await this.messagingService.getAccount(account.unipileAccountId);
        const connection = deriveAccountConnection(snapshot, undefined, account.connectionDetails, checkedAt);
        const stalled = connection.status !== "ok" && connection.status !== "connecting";
        await this.repo.updateAccountUnscoped({
          unipileAccountId: account.unipileAccountId,
          ...connection,
          ...(stalled && { syncing: false }),
        });
        refreshed += 1;
      } catch (error) {
        failed += 1;
        await this.repo.markStatusRefreshAttemptedUnscoped(account.unipileAccountId, checkedAt);
        ErrorReporter.captureException(error, {
          ...(isUnipileTransientError(error) && { level: "warning" as const }),
          tags: { unipileAccountId: account.unipileAccountId },
        });
        if (isUnipileRateLimit(error)) break;
      }
    }

    return { refreshed, failed };
  }
}
