import { CustomErrorCode } from "@/core/validation/validation.types";
import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SocialAccountService } from "./social-account.service";
import type { RelationRequestResult } from "./social-posts.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { RelationRequestResultSchema } from "./social-posts.schema";

export const CancelRelationRequestSchema = z.object({
  connectedAccountId: z.uuid(),
  invitationId: z.string().min(1),
});
type CancelRelationRequestData = Data<typeof CancelRelationRequestSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, manage: "update" })
export class CancelRelationRequestInteractor extends AuthenticatedInteractor<
  CancelRelationRequestData,
  RelationRequestResult
> {
  constructor(
    private accounts: Pick<SocialAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Write({ input: CancelRelationRequestSchema, output: RelationRequestResultSchema, tx: false })
  async invoke(data: CancelRelationRequestData): Validated<RelationRequestResult> {
    const usable = await this.accounts.usableAccount(
      data.connectedAccountId,
      CustomErrorCode.socialActionRequiresSocialAccount,
    );
    if (!usable.ok) return usable;

    const res = await this.messagingService.cancelRelationRequest({
      accountId: usable.data.unipileAccountId,
      invitationId: data.invitationId,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
