import { CustomErrorCode } from "@/core/validation/validation.types";
import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SocialAccountService } from "./social-account.service";
import type { SocialCommentList } from "./social-posts.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SocialCommentListSchema } from "./social-posts.schema";

export const ListSocialPostCommentsSchema = z.object({
  connectedAccountId: z.uuid(),
  postId: z.string().min(1),
  sortBy: z.enum(["MOST_RECENT", "MOST_RELEVANT"]).optional(),
  cursor: z.string().min(1).optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).default(10),
});
type ListSocialPostCommentsData = Data<typeof ListSocialPostCommentsSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class ListSocialPostCommentsInteractor extends AuthenticatedInteractor<
  ListSocialPostCommentsData,
  SocialCommentList
> {
  constructor(
    private accounts: Pick<SocialAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(ListSocialPostCommentsSchema)
  @ValidateOutput(SocialCommentListSchema)
  async invoke(data: ListSocialPostCommentsData): Validated<SocialCommentList> {
    const usable = await this.accounts.usableAccount(
      data.connectedAccountId,
      CustomErrorCode.socialPostsRequireSocialAccount,
    );
    if (!usable.ok) return usable;

    const res = await this.messagingService.listPostComments({
      accountId: usable.data.unipileAccountId,
      postId: data.postId,
      sortBy: data.sortBy,
      cursor: data.cursor,
      offset: data.offset,
      limit: data.limit,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
