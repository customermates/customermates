import { CustomErrorCode } from "@/core/validation/validation.types";
import { fail } from "@/core/validation/interactor-failure-server";
import type { Data, Validated } from "@/core/validation/validation.utils";

import type { MessagingService } from "../messaging.service";
import type { SocialAccountService } from "./social-account.service";
import type { SocialPost } from "./social-posts.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { retryAfterPhrase } from "../retry-after.server";
import { SocialPostSchema } from "./social-posts.schema";

export const GetSocialPostSchema = z
  .object({
    connectedAccountId: z.uuid().describe("Connected-account ID for the LinkedIn or Instagram account to use"),
    postId: z.string().min(1).describe("Provider post ID to fetch"),
  })
  .strict();
type GetSocialPostData = Data<typeof GetSocialPostSchema>;

@TenantInteractor({ resource: Resource.inboxMessages, read: true })
export class GetSocialPostInteractor extends AuthenticatedInteractor<GetSocialPostData, SocialPost> {
  constructor(
    private accounts: Pick<SocialAccountService, "usableAccount">,
    private messagingService: MessagingService,
  ) {
    super();
  }

  @Validate(GetSocialPostSchema)
  @ValidateOutput(SocialPostSchema)
  async invoke(data: GetSocialPostData): Validated<SocialPost> {
    const usable = await this.accounts.usableAccount(
      data.connectedAccountId,
      CustomErrorCode.socialPostsRequireSocialAccount,
    );
    if (!usable.ok) return usable;

    const res = await this.messagingService.getPost({
      accountId: usable.data.unipileAccountId,
      postId: data.postId,
    });
    if (!res.ok) return fail(res.error, [], { retryAfter: await retryAfterPhrase(res.retryAfterSeconds) });

    return { ok: true as const, data: res.data };
  }
}
