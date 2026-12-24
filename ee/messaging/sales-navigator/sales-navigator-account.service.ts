import type { FindUsableAccountRepo } from "../persistence/find-usable-account.repo";
import type { Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";
import type { ConnectedAccount } from "@/generated/prisma";

import { MessagingProvider } from "@/generated/prisma";

import { fail, failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

export class SalesNavigatorAccountService {
  constructor(
    private accountRepo: FindUsableAccountRepo,
    private entitlements: Pick<EntitlementService, "require">,
  ) {}

  async usableAccount(connectedAccountId: string): Validated<ConnectedAccount> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const account = await this.accountRepo.findUsableAccountByIdOrThrow(connectedAccountId);

    if (account.provider !== MessagingProvider.linkedin)
      return fail(CustomErrorCode.salesNavigatorRequiresLinkedin, [], { provider: account.provider });

    if (account.linkedinProducts.length > 0 && !account.linkedinProducts.includes("sales_navigator"))
      return failUnavailable(CustomErrorCode.salesNavigatorNotAvailable);

    return { ok: true as const, data: account };
  }
}
