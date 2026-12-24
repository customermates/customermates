import type { FindUsableAccountRepo } from "../persistence/find-usable-account.repo";
import type { CustomErrorCode } from "@/core/validation/validation.types";
import type { Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";
import type { ConnectedAccount } from "@/generated/prisma";

import { fail } from "@/core/validation/interactor-failure-server";
import { isSocialProvider } from "../provider";

type SocialAccountRefusal =
  | CustomErrorCode.socialActionRequiresSocialAccount
  | CustomErrorCode.socialPostsRequireSocialAccount;

export class SocialAccountService {
  constructor(
    private accountRepo: FindUsableAccountRepo,
    private entitlements: Pick<EntitlementService, "require">,
  ) {}

  async usableAccount(connectedAccountId: string, refusal: SocialAccountRefusal): Validated<ConnectedAccount> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const account = await this.accountRepo.findUsableAccountByIdOrThrow(connectedAccountId);

    if (!isSocialProvider(account.provider)) return fail(refusal, [], { provider: account.provider });

    return { ok: true as const, data: account };
  }
}
