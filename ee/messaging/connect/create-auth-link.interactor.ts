import type { MessagingService } from "../messaging.service";
import { CONNECTED_ACCOUNT_LIMIT_ENTITLEMENT } from "./connected-account-limit";
import type { Redirect } from "@/core/auth/auth-outcome";
import type { EntitlementService, EntitlementDenialCode } from "@/ee/subscription/entitlement.service";

import { headers } from "next/headers";
import { z } from "zod";
import * as ErrorReporter from "@/core/observability/server";
import { getTranslations } from "next-intl/server";

import { Resource, SubscriptionPlan } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { UserAccessor } from "@/core/base/user-accessor";
import { createZodError } from "@/core/validation/validation.utils";
import { resolveRequestOrigin } from "@/core/config/request-origin";
import { getEntitlements } from "@/ee/subscription/entitlements";
import { trialAccountAllowance } from "@/ee/subscription/trial-account-allowance";
import { redirectTo } from "@/core/auth/auth-outcome";
import { env } from "@/env";

import { fail } from "@/core/validation/interactor-failure-server";
import { retryAfterPhrase } from "../retry-after.server";
import { isUnipileTransientError, unipileErrorCode } from "../messaging.service";
import { UnipileRequestError } from "../unipile-request-error";
import { signHostedAuthState } from "../webhook-signature";
import { CONNECT_CHANNELS, CONNECT_CHANNEL_KEYS, ONBOARDING_CHANNEL_RETURN_PARAM } from "./connect-channels";
import type { CreateHostedAuthLinkRepo } from "./create-hosted-auth-link.repo";
import type { CreateAuthLinkSubscriptionRepo } from "./create-auth-link-subscription.repo";
import { settingsHref } from "@/core/navigation/settings-routes";
import { MINUTE_MS } from "@/core/utils/date";
import { workspaceReturnUrl } from "@/features/workspace/workspace-return-url";

const HOSTED_AUTH_EXPIRY_MINUTES = 30;

export const CreateAuthLinkSchema = z.object({
  channel: z.enum(CONNECT_CHANNEL_KEYS),
  returnTo: z.enum(["settings", "onboarding"]).optional(),
});
type CreateAuthLinkData = z.infer<typeof CreateAuthLinkSchema>;

type ConnectDenialCode = "upgradeToBusinessForMoreAccounts" | "accountLimitReached";

type Denial = { key: `ConnectedAccountsCard.${ConnectDenialCode}`; code: ConnectDenialCode };
type CreateAuthLinkFailure = { ok: false; error: z.ZodError; code?: ConnectDenialCode | EntitlementDenialCode };

@TenantInteractor({ resource: Resource.inboxMessages, manage: "create" })
export class CreateAuthLinkInteractor extends UserAccessor {
  constructor(
    private messagingService: MessagingService,
    private repo: CreateHostedAuthLinkRepo,
    private subscriptionRepo: CreateAuthLinkSubscriptionRepo,
    private entitlements: EntitlementService,
  ) {
    super();
  }

  @Validate(CreateAuthLinkSchema)
  async invoke(data: CreateAuthLinkData): Promise<Redirect | CreateAuthLinkFailure> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const denial = await this.checkAllowance();
    if (denial) {
      const t = await getTranslations();
      return {
        ok: false,
        error: createZodError(t(denial.key), [], { entitlement: CONNECTED_ACCOUNT_LIMIT_ENTITLEMENT }),
        code: denial.code,
      };
    }

    const requestOrigin = (await headers()).get("origin") ?? env.BASE_URL;
    const baseUrl = resolveRequestOrigin(requestOrigin, env.AUTH_ALLOWED_HOSTS, env.BASE_URL);
    const state = signHostedAuthState(this.userId);
    const expiresOn = new Date(Date.now() + HOSTED_AUTH_EXPIRY_MINUTES * MINUTE_MS).toISOString();

    const entry: { providers: readonly string[]; config?: Record<string, unknown> } = CONNECT_CHANNELS[data.channel];
    let link: string;
    try {
      link = await this.messagingService.createAuthLink({
        providers: [...entry.providers],
        redirectUri: workspaceReturnUrl(
          baseUrl,
          this.user.company?.slug,
          data.returnTo === "onboarding"
            ? `/onboarding/wizard?${ONBOARDING_CHANNEL_RETURN_PARAM}=${encodeURIComponent(data.channel)}`
            : settingsHref("connections"),
        ),
        expiresOn,
        state,
        ...(entry.config ? { config: entry.config } : {}),
      });
    } catch (err) {
      if (!(err instanceof UnipileRequestError)) throw err;

      ErrorReporter.captureException(err, {
        ...(isUnipileTransientError(err) && { level: "warning" as const }),
        tags: { kind: "unipile-auth-link" },
      });
      return fail(unipileErrorCode(err), [], { retryAfter: await retryAfterPhrase(err.retryAfterSeconds) });
    }

    return redirectTo(link);
  }

  private async checkAllowance(): Promise<Denial | null> {
    const subscription = await this.subscriptionRepo.getSubscriptionOrThrow();

    const included = getEntitlements(subscription.plan).includedAccountsPerUser;
    if (included === "unlimited") return null;

    const allowed = trialAccountAllowance({ subscription, included, email: this.user.email });
    if ((await this.repo.countActiveAccountsForUser()) < allowed) return null;

    if (subscription.plan === SubscriptionPlan.business || subscription.plan === SubscriptionPlan.max)
      return { key: "ConnectedAccountsCard.accountLimitReached", code: "accountLimitReached" };

    return {
      key: "ConnectedAccountsCard.upgradeToBusinessForMoreAccounts",
      code: "upgradeToBusinessForMoreAccounts",
    };
  }
}
