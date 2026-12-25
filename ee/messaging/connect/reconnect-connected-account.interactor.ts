import type { MessagingService } from "../messaging.service";
import type { Redirect } from "@/core/auth/auth-outcome";
import type { Data } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import { headers } from "next/headers";
import { z } from "zod";
import * as ErrorReporter from "@/core/observability/server";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { UserAccessor } from "@/core/base/user-accessor";
import { resolveRequestOrigin } from "@/core/config/request-origin";
import { redirectTo } from "@/core/auth/auth-outcome";
import { signHostedAuthState } from "../webhook-signature";
import { fail, failNotFound } from "@/core/validation/interactor-failure-server";
import { retryAfterPhrase } from "../retry-after.server";
import { isUnipileTransientError, unipileErrorCode } from "../messaging.service";
import { UnipileRequestError } from "../unipile-request-error";
import { env } from "@/env";
import type { ReconnectConnectedAccountRepo } from "./reconnect-connected-account.repo";
import { settingsHref } from "@/core/navigation/settings-routes";
import { MINUTE_MS } from "@/core/utils/date";
import { workspaceReturnUrl } from "@/features/workspace/workspace-return-url";

const HOSTED_AUTH_EXPIRY_MINUTES = 30;

const Schema = z.object({ id: z.uuid() });
type ReconnectConnectedAccountData = Data<typeof Schema>;

@TenantInteractor({ resource: Resource.inboxMessages, manage: "update" })
export class ReconnectConnectedAccountInteractor extends UserAccessor {
  constructor(
    private repo: ReconnectConnectedAccountRepo,
    private messagingService: MessagingService,
    private entitlements: EntitlementService,
  ) {
    super();
  }

  @Validate(Schema)
  async invoke(data: ReconnectConnectedAccountData): Promise<Redirect | { ok: false; error: z.ZodError }> {
    const denied = await this.entitlements.require("messaging");
    if (denied) return denied;

    const account = await this.repo.findOwnedAccountById(data.id);
    if (!account) return failNotFound(CustomErrorCode.connectedAccountNotFound, ["id"]);

    const requestOrigin = (await headers()).get("origin") ?? env.BASE_URL;
    const baseUrl = resolveRequestOrigin(requestOrigin, env.AUTH_ALLOWED_HOSTS, env.BASE_URL);
    const state = signHostedAuthState(this.userId);
    const expiresOn = new Date(Date.now() + HOSTED_AUTH_EXPIRY_MINUTES * MINUTE_MS).toISOString();

    let link: string;
    try {
      link = await this.messagingService.createReconnectAuthLink({
        accountId: account.unipileAccountId,
        redirectUri: workspaceReturnUrl(baseUrl, this.user.company?.slug, settingsHref("connections")),
        expiresOn,
        state,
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
}
