import type { MessagingService } from "@/ee/messaging/messaging.service";
import type { DeleteOrphanedUnipileAccountsRepo } from "./delete-orphaned-unipile-accounts.repo";

import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { DAY_MS } from "@/core/utils/date";

const ORPHAN_MIN_AGE_MS = DAY_MS;
const MAX_DELETIONS_PER_RUN = 20;

@SystemInteractor
export class DeleteOrphanedUnipileAccountsInteractor {
  constructor(
    private repo: DeleteOrphanedUnipileAccountsRepo,
    private messagingService: MessagingService,
  ) {}

  async invoke(): Promise<void> {
    const unipileAccounts = await this.messagingService.listAccounts();
    const referencedIds = new Set(await this.repo.findActiveUnipileAccountIdsUnscoped());

    const cutoff = Date.now() - ORPHAN_MIN_AGE_MS;
    const orphans = unipileAccounts.filter(
      (account) => !referencedIds.has(account.id) && account.createdAt.getTime() < cutoff,
    );
    if (orphans.length === 0) return;
    if (orphans.length > MAX_DELETIONS_PER_RUN) {
      throw new Error(
        `Orphaned Unipile account sweep aborted: ${orphans.length} orphans exceed the per-run limit of ${MAX_DELETIONS_PER_RUN}`,
      );
    }

    for (const orphan of orphans) await this.messagingService.deleteAccount({ accountId: orphan.id });
  }
}
