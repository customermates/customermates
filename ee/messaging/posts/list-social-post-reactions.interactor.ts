import { CustomErrorCode } from "@/core/validation/validation.types";
import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SocialAccountService } from "./social-account.service";
import type { SocialReactionList } from "./social-posts.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SocialReactionListSchema } from "./social-posts.schema";

const ListSocialPostReactionsSchema = z.object({
  connectedAccountId: z.uuid(),
  postId: z.string().min(1),
  cursor: z.string().min(1).optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type ListSocialPostReactionsData = Data<typeof ListSocialPostReactionsSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class ListSocialPostReactionsInteractor extends AuthenticatedInteractor<
  ListSocialPostReactionsData,
  SocialReactionList
> {
  constructor(
    private accounts: Pick<SocialAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(ListSocialPostReactionsSchema)
  @ValidateOutput(SocialReactionListSchema)
  async invoke(data: ListSocialPostReactionsData): Validated<SocialReactionList> {
    const usable = await this.accounts.usableAccount(
      data.connectedAccountId,
      CustomErrorCode.socialPostsRequireSocialAccount,
    );
    if (!usable.ok) return usable;

    const res = await this.messagingService.listPostReactions({
      accountId: usable.data.unipileAccountId,
      postId: data.postId,
      cursor: data.cursor,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
