import { z } from "zod";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { type Data, type Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import type { AgentUsageService } from "./agent-usage.service";
import { AgentUsageViewSchema, toAgentUsageView } from "./agent-usage.service";
import type { AgentConversationRepo } from "./agent-conversation.repo";
import type { RecordSuggestionSignals } from "./record-suggestion-signals";

import { AgentConversationSummarySchema, AgentDataCountsSchema } from "./agent-chat.schema";
import { resolveAgentModel } from "./model-catalog";
import { FREE_PLAN_UPGRADE_PLAN, PURCHASABLE_PLAN_IDS } from "@/core/commercial/plan-catalog";

const OutputSchema = z.discriminatedUnion("enabled", [
  z.object({ enabled: z.literal(false), upgradePlan: z.enum(PURCHASABLE_PLAN_IDS).optional() }),
  z.object({
    enabled: z.literal(true),
    usage: AgentUsageViewSchema,
    counts: AgentDataCountsSchema,
    conversationId: z.string().nullable(),
    conversations: z.array(AgentConversationSummarySchema),
    archivedConversations: z.array(AgentConversationSummarySchema),
    conversationNextCursor: z.string().nullable(),
    archivedConversationNextCursor: z.string().nullable(),
  }),
]);

type AgentConfig = Data<typeof OutputSchema>;

@AllowInDemoMode
@TenantInteractor()
export class GetAgentConfigInteractor extends AuthenticatedInteractor<void, AgentConfig> {
  constructor(
    private repo: Pick<
      AgentConversationRepo,
      "findMyConversation" | "getSuggestionSignals" | "listConversationPage" | "normalizeExpiredAgentRunLease"
    >,
    private usageService: AgentUsageService,
    private entitlements: EntitlementService,
    private recordSignals: RecordSuggestionSignals,
  ) {
    super();
  }

  @ValidateOutput(OutputSchema)
  async invoke(): Validated<AgentConfig> {
    const denied = await this.entitlements.require("agentChat");
    if (denied) {
      return {
        ok: true as const,
        data: {
          enabled: false as const,
          ...(denied.code === "agentChatRequiresPlan" ? { upgradePlan: FREE_PLAN_UPGRADE_PLAN } : {}),
        },
      };
    }

    await this.repo.normalizeExpiredAgentRunLease(new Date(), resolveAgentModel().modelId);

    const [usage, systemCounts, recordCounts, conversation, conversationPage, archivedConversationPage] =
      await Promise.all([
        this.usageService.getUsageSummary(this.userId),
        this.repo.getSuggestionSignals(),
        this.recordSignals.read(),
        this.repo.findMyConversation(),
        this.repo.listConversationPage({ archived: false }),
        this.repo.listConversationPage({ archived: true }),
      ]);

    return {
      ok: true as const,
      data: {
        enabled: true as const,
        usage: toAgentUsageView(usage),
        counts: { ...systemCounts, ...recordCounts },
        conversationId: conversation?.id ?? null,
        conversations: conversationPage.conversations,
        archivedConversations: archivedConversationPage.conversations,
        conversationNextCursor: conversationPage.nextCursor,
        archivedConversationNextCursor: archivedConversationPage.nextCursor,
      },
    };
  }
}
