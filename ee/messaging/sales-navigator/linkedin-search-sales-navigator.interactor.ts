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
import { SalesListItemPageSchema } from "./sales-navigator.schema";

export const LinkedinSearchSalesNavigatorSchema = z.object({
  connectedAccountId: z.uuid(),
  url: z
    .string()
    .url()
    .refine(
      (value) => {
        try {
          const { hostname, pathname } = new URL(value);
          return (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com")) && pathname.startsWith("/sales");
        } catch {
          return false;
        }
      },
      {
        error: "url must be a LinkedIn Sales Navigator search URL (linkedin.com/sales/...)",
      },
    ),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type LinkedinSearchSalesNavigatorData = Data<typeof LinkedinSearchSalesNavigatorSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class LinkedinSearchSalesNavigatorInteractor extends AuthenticatedInteractor<
  LinkedinSearchSalesNavigatorData,
  SalesListItemPage
> {
  constructor(
    private accounts: Pick<SalesNavigatorAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(LinkedinSearchSalesNavigatorSchema)
  @ValidateOutput(SalesListItemPageSchema)
  async invoke(data: LinkedinSearchSalesNavigatorData): Validated<SalesListItemPage> {
    const usable = await this.accounts.usableAccount(data.connectedAccountId);
    if (!usable.ok) return usable;

    const res = await this.messagingService.searchSalesNavigator({
      accountId: usable.data.unipileAccountId,
      url: data.url,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
