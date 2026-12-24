import { CustomErrorCode } from "@/core/validation/validation.types";
import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SocialAccountService } from "./social-account.service";
import type { RelationRequestList } from "./social-posts.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { RelationRequestListSchema } from "./social-posts.schema";

export const ListRelationRequestsSchema = z.object({
  connectedAccountId: z.uuid(),
  direction: z.enum(["received", "sent"]).default("received"),
  cursor: z.string().min(1).optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type ListRelationRequestsData = Data<typeof ListRelationRequestsSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class ListRelationRequestsInteractor extends AuthenticatedInteractor<
  ListRelationRequestsData,
  RelationRequestList
> {
  constructor(
    private accounts: Pick<SocialAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(ListRelationRequestsSchema)
  @ValidateOutput(RelationRequestListSchema)
  async invoke(data: ListRelationRequestsData): Validated<RelationRequestList> {
    const usable = await this.accounts.usableAccount(
      data.connectedAccountId,
      CustomErrorCode.socialActionRequiresSocialAccount,
    );
    if (!usable.ok) return usable;

    const res = await this.messagingService.listRelationRequests({
      accountId: usable.data.unipileAccountId,
      direction: data.direction,
      cursor: data.cursor,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
