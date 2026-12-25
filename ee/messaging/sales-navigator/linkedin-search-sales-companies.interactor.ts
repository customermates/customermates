import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SalesNavigatorAccountService } from "./sales-navigator-account.service";
import type { SalesCompanyPage } from "./sales-navigator.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SalesCompanyFiltersSchema, SalesCompanyPageSchema } from "./sales-navigator.schema";

export const LinkedinSearchSalesCompaniesSchema = z.object({
  connectedAccountId: z.uuid(),
  filters: SalesCompanyFiltersSchema.optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type LinkedinSearchSalesCompaniesData = Data<typeof LinkedinSearchSalesCompaniesSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class LinkedinSearchSalesCompaniesInteractor extends AuthenticatedInteractor<
  LinkedinSearchSalesCompaniesData,
  SalesCompanyPage
> {
  constructor(
    private accounts: Pick<SalesNavigatorAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(LinkedinSearchSalesCompaniesSchema)
  @ValidateOutput(SalesCompanyPageSchema)
  async invoke(data: LinkedinSearchSalesCompaniesData): Validated<SalesCompanyPage> {
    const usable = await this.accounts.usableAccount(data.connectedAccountId);
    if (!usable.ok) return usable;

    const res = await this.messagingService.searchSalesCompanies({
      accountId: usable.data.unipileAccountId,
      filters: data.filters,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
