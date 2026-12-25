import { z } from "zod";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { type Data, type Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";
import { env } from "@/env";
import { AgentConversationOrigin } from "@/generated/prisma";

import type { AgentConversationRepo } from "./agent-conversation.repo";
import { clientSafeAgentMessageParts } from "./agent-chat.schema";
import { sanitizeAgentConversationTitle } from "./agent-output-safety";
import { AgentMessagePageSchema, AgentMessageTurnSchema, type AgentMessagePageData } from "./agent-history";
import { isAgentTurnStopReason } from "./agent-turn-request";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

const Schema = AgentMessagePageSchema;

type GetAgentConversationData = AgentMessagePageData;

const OutputSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  messages: z.array(
    z.object({
      id: z.string(),
      role: z.string(),
      parts: z.array(z.any()),
      createdAt: z.date(),
      turn: AgentMessageTurnSchema.nullable(),
    }),
  ),
  nextCursor: z.string().nullable(),
  activeTurn: z.boolean(),
});

type AgentConversationDetail = Data<typeof OutputSchema>;

@AllowInDemoMode
@TenantInteractor()
export class GetAgentConversationInteractor extends AuthenticatedInteractor<
  GetAgentConversationData,
  AgentConversationDetail
> {
  constructor(
    private repo: Pick<AgentConversationRepo, "findConversation" | "hasRunningTurn" | "listMessagePage">,
    private entitlements: EntitlementService,
  ) {
    super();
  }

  @Validate(Schema)
  @ValidateOutput(OutputSchema)
  async invoke(data: GetAgentConversationData): Validated<AgentConversationDetail> {
    const denied = await this.entitlements.require("agentChat");
    if (denied) return denied;

    const conversation = await this.repo.findConversation(data.conversationId);
    if (!conversation) return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    const [page, activeTurn] = await Promise.all([
      this.repo.listMessagePage(conversation.id, data.before),
      this.repo.hasRunningTurn(conversation.id),
    ]);
    const messages = page.messages;
    const safeMessages = messages.map((message) => {
      const storedStopReason = message.turnRequest?.stopReason ?? null;
      if (storedStopReason !== null && !isAgentTurnStopReason(storedStopReason))
        throw new Error("Stored agent turn stop reason is invalid.");

      return {
        id: message.id,
        role: message.role,
        parts: clientSafeAgentMessageParts(message.parts, {
          sanitizeText: message.role !== "user",
          wikiBaseUrl: env.BASE_URL,
          allowContext: message.role === "user",
          surface: conversation.origin === AgentConversationOrigin.routine ? "routine" : "chat",
        }),
        createdAt: message.createdAt,
        turn:
          message.role === "user" && message.turnRequest
            ? {
                clientRequestId: message.turnRequest.clientRequestId,
                status: message.turnRequest.status,
                assistantMessageId: message.turnRequest.assistantMessageId,
                terminalCode: message.turnRequest.terminalCode,
                stopReason: storedStopReason,
              }
            : null,
      };
    });
    return {
      ok: true as const,
      data: {
        id: conversation.id,
        title: sanitizeAgentConversationTitle(conversation.title),
        messages: safeMessages,
        nextCursor: page.nextCursor,
        activeTurn,
      },
    };
  }
}
