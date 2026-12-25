import { beforeEach, describe, expect, it, vi } from "vitest";

import { MessagingProvider } from "@/generated/prisma";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE, createMockDiModule, MOCK_ZOD_MODULE } from "@/tests/helpers/interactor-test-setup";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { createZodError } from "@/core/validation/validation.utils";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
  getLocale: () => Promise.resolve("en"),
}));

const { SocialAccountService } = await import("../social-account.service");
const { AcceptRelationRequestInteractor } = await import("../accept-relation-request.interactor");
const { CancelRelationRequestInteractor } = await import("../cancel-relation-request.interactor");
const { CommentOnSocialPostInteractor } = await import("../comment-on-social-post.interactor");
const { CreateRelationRequestInteractor } = await import("../create-relation-request.interactor");
const { GetSocialPostInteractor } = await import("../get-social-post.interactor");
const { GetSocialProfileInteractor } = await import("../get-social-profile.interactor");
const { ListManagedCompanyPagesInteractor } = await import("../list-managed-company-pages.interactor");
const { ListRelationRequestsInteractor } = await import("../list-relation-requests.interactor");
const { ListSocialCommentReactionsInteractor } = await import("../list-social-comment-reactions.interactor");
const { ListSocialPostCommentsInteractor } = await import("../list-social-post-comments.interactor");
const { ListSocialPostReactionsInteractor } = await import("../list-social-post-reactions.interactor");
const { ListSocialPostsInteractor } = await import("../list-social-posts.interactor");
const { PublishSocialPostInteractor } = await import("../publish-social-post.interactor");

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const POSTS = CustomErrorCode.socialPostsRequireSocialAccount;
const ACTION = CustomErrorCode.socialActionRequiresSocialAccount;
const REFUSALS = [POSTS, ACTION] as const;
const SOCIAL = ["linkedin", "instagram"] as const;
const OTHER_PROVIDERS = Object.values(MessagingProvider).filter(
  (provider) => !(SOCIAL as readonly string[]).includes(provider),
);

const DENIAL = {
  ok: false,
  error: createZodError("messagingRequiresPro", [], { entitlement: "messagingRequiresPro" }),
  code: "messagingRequiresPro",
};

const accountOf = (provider: MessagingProvider) => ({ provider, status: "ok", unipileAccountId: "acc_1" });

function serviceFor(provider: MessagingProvider, denial: typeof DENIAL | null = null) {
  const accountRepo = { findUsableAccountByIdOrThrow: vi.fn().mockResolvedValue(accountOf(provider)) };
  const entitlements = { require: vi.fn().mockResolvedValue(denial) };
  return { accountRepo, entitlements, service: new SocialAccountService(accountRepo as never, entitlements) };
}

beforeEach(() => vi.clearAllMocks());

describe("the account for posts and contact requests", () => {
  it.each(REFUSALS)("answers with the plan before it looks the account up (%s)", async (refusal) => {
    for (const provider of Object.values(MessagingProvider)) {
      const { accountRepo, entitlements, service } = serviceFor(provider, DENIAL);

      expect(await service.usableAccount(ACCOUNT_ID, refusal)).toBe(DENIAL);
      expect(entitlements.require).toHaveBeenCalledExactlyOnceWith("messaging");
      expect(accountRepo.findUsableAccountByIdOrThrow).not.toHaveBeenCalled();
    }
  });

  it("passes the error of an account nobody may use on", async () => {
    const { accountRepo, service } = serviceFor("linkedin");
    const missing = new Error("no account");
    accountRepo.findUsableAccountByIdOrThrow.mockRejectedValue(missing);

    await expect(service.usableAccount(ACCOUNT_ID, POSTS)).rejects.toBe(missing);
  });

  it.each(OTHER_PROVIDERS)("refuses an account of %s with the error of the caller and names it", async (provider) => {
    for (const refusal of REFUSALS) {
      const result = await serviceFor(provider).service.usableAccount(ACCOUNT_ID, refusal);

      expect(result.ok ? [] : result.error.issues).toEqual([
        { code: "custom", message: refusal, path: [], params: { provider, error: refusal } },
      ]);
    }
  });

  it.each(SOCIAL)("returns an account of %s", async (provider) => {
    for (const refusal of REFUSALS) {
      const { accountRepo, service } = serviceFor(provider);

      expect(await service.usableAccount(ACCOUNT_ID, refusal)).toEqual({ ok: true, data: accountOf(provider) });
      expect(accountRepo.findUsableAccountByIdOrThrow).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID);
    }
  });
});

const INTERACTORS = [
  { Interactor: ListSocialPostsInteractor, refusal: POSTS, call: "listUserPosts", input: {} },
  { Interactor: GetSocialPostInteractor, refusal: POSTS, call: "getPost", input: { postId: "post_1" } },
  {
    Interactor: ListSocialPostCommentsInteractor,
    refusal: POSTS,
    call: "listPostComments",
    input: { postId: "post_1" },
  },
  {
    Interactor: ListSocialCommentReactionsInteractor,
    refusal: POSTS,
    call: "listCommentReactions",
    input: { postId: "post_1", commentId: "comment_1" },
  },
  {
    Interactor: ListSocialPostReactionsInteractor,
    refusal: POSTS,
    call: "listPostReactions",
    input: { postId: "post_1" },
  },
  {
    Interactor: GetSocialProfileInteractor,
    refusal: ACTION,
    call: "getSocialProfile",
    input: { identifier: "person_1" },
  },
  { Interactor: ListManagedCompanyPagesInteractor, refusal: ACTION, call: "listManagedCompanyPages", input: {} },
  { Interactor: ListRelationRequestsInteractor, refusal: ACTION, call: "listRelationRequests", input: {} },
  {
    Interactor: CreateRelationRequestInteractor,
    refusal: ACTION,
    call: "createRelationRequest",
    input: { identifier: "person_1" },
  },
  {
    Interactor: AcceptRelationRequestInteractor,
    refusal: ACTION,
    call: "acceptRelationRequest",
    input: { invitationId: "invitation_1" },
  },
  {
    Interactor: CancelRelationRequestInteractor,
    refusal: ACTION,
    call: "cancelRelationRequest",
    input: { invitationId: "invitation_1" },
  },
  { Interactor: PublishSocialPostInteractor, refusal: ACTION, call: "createPost", input: { text: "Hello" } },
  {
    Interactor: CommentOnSocialPostInteractor,
    refusal: ACTION,
    call: "addPostComment",
    input: { postId: "post_1", text: "Hello" },
  },
];

describe.each(INTERACTORS)("$call asks for the account first", ({ Interactor, refusal, call, input }) => {
  const request = { connectedAccountId: ACCOUNT_ID, ...input } as never;
  const unused = {} as never;

  it("returns the refusal and asks the provider nothing", async () => {
    const accounts = { usableAccount: vi.fn().mockResolvedValue(DENIAL) };
    const provider = vi.fn();

    const result = await new Interactor(accounts, { [call]: provider } as never, unused, unused, unused).invoke(
      request,
    );

    expect(result).toEqual(DENIAL);
    expect(accounts.usableAccount).toHaveBeenCalledExactlyOnceWith(ACCOUNT_ID, refusal);
    expect(provider).not.toHaveBeenCalled();
  });

  it("asks the provider with that account and returns its failure", async () => {
    const accounts = { usableAccount: vi.fn().mockResolvedValue({ ok: true, data: accountOf("linkedin") }) };
    const provider = vi
      .fn()
      .mockResolvedValue({ ok: false, error: CustomErrorCode.unipileRateLimit, retryAfterSeconds: 30 });

    const result = await new Interactor(accounts, { [call]: provider } as never, unused, unused, unused).invoke(
      request,
    );

    expect(provider).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ accountId: "acc_1" }));
    expect(result).toMatchObject({
      ok: false,
      error: { issues: [{ params: { error: CustomErrorCode.unipileRateLimit } }] },
    });
  });
});
