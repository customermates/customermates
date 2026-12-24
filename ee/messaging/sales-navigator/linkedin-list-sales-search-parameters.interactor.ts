import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SalesNavigatorAccountService } from "./sales-navigator-account.service";
import type { SalesSearchParameterPage } from "./sales-navigator.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SalesSearchParameterPageSchema, SalesSearchParameterTypeSchema } from "./sales-navigator.schema";

export const LinkedinListSalesSearchParametersSchema = z.object({
  connectedAccountId: z.uuid(),
  type: SalesSearchParameterTypeSchema,
  keywords: z.string().optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type LinkedinListSalesSearchParametersData = Data<typeof LinkedinListSalesSearchParametersSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class LinkedinListSalesSearchParametersInteractor extends AuthenticatedInteractor<
  LinkedinListSalesSearchParametersData,
  SalesSearchParameterPage
> {
  constructor(
    private accounts: Pick<SalesNavigatorAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(LinkedinListSalesSearchParametersSchema)
  @ValidateOutput(SalesSearchParameterPageSchema)
  async invoke(data: LinkedinListSalesSearchParametersData): Validated<SalesSearchParameterPage> {
    const usable = await this.accounts.usableAccount(data.connectedAccountId);
    if (!usable.ok) return usable;

    const res = await this.messagingService.listSalesSearchParameters({
      accountId: usable.data.unipileAccountId,
      type: data.type,
      keywords: data.keywords,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
