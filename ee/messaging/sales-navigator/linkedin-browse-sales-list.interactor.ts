import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SalesNavigatorAccountService } from "./sales-navigator-account.service";
import type { SalesListItemPage } from "./sales-navigator.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SalesListItemPageSchema, SalesListKindSchema } from "./sales-navigator.schema";

export const LinkedinBrowseSalesListSchema = z.object({
  connectedAccountId: z.uuid(),
  kind: SalesListKindSchema.default("leads"),
  listId: z.string().min(1),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type LinkedinBrowseSalesListData = Data<typeof LinkedinBrowseSalesListSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class LinkedinBrowseSalesListInteractor extends AuthenticatedInteractor<
  LinkedinBrowseSalesListData,
  SalesListItemPage
> {
  constructor(
    private accounts: Pick<SalesNavigatorAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(LinkedinBrowseSalesListSchema)
  @ValidateOutput(SalesListItemPageSchema)
  async invoke(data: LinkedinBrowseSalesListData): Validated<SalesListItemPage> {
    const usable = await this.accounts.usableAccount(data.connectedAccountId);
    if (!usable.ok) return usable;

    const res = await this.messagingService.browseSalesList({
      accountId: usable.data.unipileAccountId,
      kind: data.kind,
      listId: data.listId,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
