import type { ZodOpenApiOperationObject } from "zod-openapi";

import { z } from "zod";

import {
  CommonApiResponses,
  MessagingProviderApiResponses,
  NotFoundApiResponse,
} from "@/core/api/structured-interactor-handler";

import { AcceptRelationRequestSchema } from "./accept-relation-request.interactor";
import { CancelRelationRequestSchema } from "./cancel-relation-request.interactor";
import { CreateRelationRequestSchema } from "./create-relation-request.interactor";
import { GetSocialPostSchema } from "./get-social-post.interactor";
import { GetSocialProfileSchema } from "./get-social-profile.interactor";
import { ListRelationRequestsSchema } from "./list-relation-requests.interactor";
import { ListSocialPostCommentsSchema } from "./list-social-post-comments.interactor";
import { ListSocialPostsSchema } from "./list-social-posts.interactor";
import {
  RelationRequestListSchema,
  RelationRequestResultSchema,
  SocialCommentListSchema,
  SocialPostListSchema,
  SocialPostSchema,
  SocialProfileSchema,
  SocialReactionListSchema,
} from "./social-posts.schema";

const EXAMPLE_CONNECTED_ACCOUNT_ID = "00000000-0000-4000-8000-000000000001";
const EXAMPLE_PERSON_ID = "ACoAAExampleProviderProfileId";
const SocialPostsBodySchema = z
  .union([GetSocialPostSchema.meta({ title: "Single post" }), ListSocialPostsSchema])
  .describe("List an author's posts, continue that list, or fetch one returned post by ID");

const SocialPostEngagementBodySchema = ListSocialPostCommentsSchema.extend({
  kind: z
    .enum(["reactions", "comments"])
    .default("comments")
    .describe(
      "comments (default) lists the post's comments; reactions lists who reacted to the post. Ignored when commentId is set",
    ),
  commentId: z.string().optional().describe("If set, list reactions on this comment instead of the post's comments"),
});

export const getSocialPostsOperation: ZodOpenApiOperationObject = {
  operationId: "getSocialPosts",
  summary: "List or fetch social posts",
  description:
    "Reads LinkedIn or Instagram posts through a connected account. Use [].id from GET /v1/messaging/connected-accounts as connectedAccountId. Use authorIdentifier='me' for the account owner, id from POST /v1/messaging/social-profiles/search, data[].author.id from a post-list response, or author.id from a single-post response. A messaging participant can first be resolved from items[].participants[].identifier returned by POST /v1/messaging/threads/search. For the first page, omit cursor and offset. For a cursor continuation, repeat connectedAccountId, authorIdentifier and limit, copy next_cursor from the previous response into cursor, and omit offset. Stop when next_cursor is null. An offset continuation requires a positive cumulative offset. Set postId instead to data[].id from a previous post-list response to fetch that post.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: SocialPostsBodySchema,
        examples: {
          accountOwnerFirstPage: {
            summary: "First page of the account owner's posts",
            description: "Use [].id from GET /v1/messaging/connected-accounts as connectedAccountId.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              authorIdentifier: "me",
              limit: 10,
            },
          },
          personFirstPage: {
            summary: "First page for a resolved person",
            description: "Use id returned by POST /v1/messaging/social-profiles/search as authorIdentifier.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              authorIdentifier: EXAMPLE_PERSON_ID,
              limit: 10,
            },
          },
          cursorContinuation: {
            summary: "Continue the same person's result",
            description:
              "Repeat connectedAccountId, authorIdentifier and limit from the previous request, and copy the previous response's next_cursor into cursor.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              authorIdentifier: EXAMPLE_PERSON_ID,
              cursor: "AQEFAExampleNextCursor",
              limit: 10,
            },
          },
          offsetContinuation: {
            summary: "Continue with a cumulative offset",
            description:
              "Repeat connectedAccountId, authorIdentifier and limit from the previous request, and set offset to the number of posts already returned.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              authorIdentifier: EXAMPLE_PERSON_ID,
              offset: 10,
              limit: 10,
            },
          },
          singlePost: {
            summary: "Fetch one returned post",
            description: "Use data[].id from a previous post-list response as postId.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              postId: "WyJhY3Rpdml0eTo3NDQ3MjYwMjQ1OTUwNjQ4MzIwIiwidWdjUG9zdDo3NDQ3MjYwMTgwOTM0Nzg3MDc0Il0=",
            },
          },
        },
      },
    },
  },
  responses: {
    "200": {
      description: "A page of posts, or a single post when postId is set.",
      content: {
        "application/json": {
          schema: z.union([SocialPostListSchema, SocialPostSchema]),
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const getSocialPostEngagementOperation: ZodOpenApiOperationObject = {
  operationId: "getSocialPostEngagement",
  summary: "List post comments or reactions",
  description:
    "Reads engagement on a social post: kind=comments (default) lists the post's comments, kind=reactions lists who reacted to the post, or set commentId to list reactions on that specific comment (kind is ignored). Requires a connected LinkedIn or Instagram account.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: SocialPostEngagementBodySchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of comments, or reactions when commentId is set.",
      content: {
        "application/json": {
          schema: z.union([SocialCommentListSchema, SocialReactionListSchema]),
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const getSocialProfileOperation: ZodOpenApiOperationObject = {
  operationId: "getSocialProfile",
  summary: "Get a social profile",
  description:
    "Reads a person or company profile through a connected account. Use [].id from GET /v1/messaging/connected-accounts as connectedAccountId. For a person, use profileType=person with 'me', items[].participants[].identifier from POST /v1/messaging/threads/search, id returned by this endpoint, data[].author.id from a social-post or comment list, author.id from a single-post response, data[].sender.id from a reaction list, a LinkedIn Classic public profile slug, or an Instagram username. Reuse this endpoint's id with profileType=person or as a social-post authorIdentifier. For a LinkedIn company, use profileType=company with data[].id from POST /v1/messaging/sales-navigator/search/companies or data[].current_positions[].company_id from POST /v1/messaging/sales-navigator/search/people. Company lookup is LinkedIn-only.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: GetSocialProfileSchema,
        examples: {
          accountOwner: {
            summary: "Connected-account owner",
            description: "Use [].id from GET /v1/messaging/connected-accounts as connectedAccountId.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              identifier: "me",
              profileType: "person",
            },
          },
          linkedInPerson: {
            summary: "LinkedIn person",
            description:
              "identifier may be items[].participants[].identifier from POST /v1/messaging/threads/search or a LinkedIn Classic public profile slug.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              identifier: "example-person",
              profileType: "person",
            },
          },
          linkedInCompany: {
            summary: "LinkedIn company",
            description:
              "Use data[].id from POST /v1/messaging/sales-navigator/search/companies or data[].current_positions[].company_id from POST /v1/messaging/sales-navigator/search/people.",
            value: {
              connectedAccountId: EXAMPLE_CONNECTED_ACCOUNT_ID,
              identifier: "1035",
              profileType: "company",
            },
          },
        },
      },
    },
  },
  responses: {
    "200": {
      description: "The requested social profile.",
      content: {
        "application/json": {
          schema: SocialProfileSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const listRelationRequestsOperation: ZodOpenApiOperationObject = {
  operationId: "listRelationRequests",
  summary: "List received relation requests",
  description:
    "Lists the connection / relation requests received by the owner of a connected LinkedIn or Instagram account. Requires a connected LinkedIn or Instagram account.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: ListRelationRequestsSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of received relation requests.",
      content: {
        "application/json": {
          schema: RelationRequestListSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const createRelationRequestOperation: ZodOpenApiOperationObject = {
  operationId: "createRelationRequest",
  summary: "Send a relation request",
  description:
    "Sends a real connection / relation request from a connected LinkedIn or Instagram account to identifier, with an optional short message. Requires a connected LinkedIn or Instagram account.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: CreateRelationRequestSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The created relation request.",
      content: {
        "application/json": {
          schema: RelationRequestResultSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const acceptRelationRequestOperation: ZodOpenApiOperationObject = {
  operationId: "acceptRelationRequest",
  summary: "Accept a relation request",
  description:
    "Accepts a received relation request by invitationId on a connected LinkedIn or Instagram account. Requires a connected LinkedIn or Instagram account.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: AcceptRelationRequestSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The accepted relation request.",
      content: {
        "application/json": {
          schema: RelationRequestResultSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const cancelRelationRequestOperation: ZodOpenApiOperationObject = {
  operationId: "cancelRelationRequest",
  summary: "Cancel a relation request",
  description:
    "Withdraws or refuses a relation request by invitationId on a connected LinkedIn or Instagram account. Requires a connected LinkedIn or Instagram account.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: CancelRelationRequestSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "The canceled relation request.",
      content: {
        "application/json": {
          schema: RelationRequestResultSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};
