import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SalesNavigatorAccountService } from "./sales-navigator-account.service";
import type { LinkedinSaveToSalesListResult } from "./sales-navigator.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SalesListKindSchema, LinkedinSaveToSalesListResultSchema } from "./sales-navigator.schema";

export const LinkedinSaveToSalesListSchema = z.object({
  connectedAccountId: z.uuid(),
  kind: SalesListKindSchema.default("leads"),
  listId: z.string().min(1),
  providerId: z.string().min(1),
});
type LinkedinSaveToSalesListData = Data<typeof LinkedinSaveToSalesListSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, manage: "create" })
export class LinkedinSaveToSalesListInteractor extends AuthenticatedInteractor<
  LinkedinSaveToSalesListData,
  LinkedinSaveToSalesListResult
> {
  constructor(
    private accounts: Pick<SalesNavigatorAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Write({ input: LinkedinSaveToSalesListSchema, output: LinkedinSaveToSalesListResultSchema, tx: false })
  async invoke(data: LinkedinSaveToSalesListData): Validated<LinkedinSaveToSalesListResult> {
    const usable = await this.accounts.usableAccount(data.connectedAccountId);
    if (!usable.ok) return usable;

    const res = await this.messagingService.saveToSalesList({
      accountId: usable.data.unipileAccountId,
      kind: data.kind,
      listId: data.listId,
      providerId: data.providerId,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
