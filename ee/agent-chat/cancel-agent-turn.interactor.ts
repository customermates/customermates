import { z } from "zod";

import * as ErrorReporter from "@/core/observability/server";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { type Data, type Validated } from "@/core/validation/validation.utils";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import type { AgentConversationRepo } from "./agent-conversation.repo";
import { agentApprovalHookToken } from "./agent-approval-resume";
import { agentUiCommandHookToken } from "./agent-ui-command";
import type { BackgroundTaskService } from "@/core/utils/background-task.service";

const Schema = z.object({ conversationId: z.uuid() }).strict();

export type CancelAgentTurnData = Data<typeof Schema>;

const OutputSchema = z.object({ cancelling: z.boolean() });

@TenantInteractor()
export class CancelAgentTurnInteractor extends AuthenticatedInteractor<CancelAgentTurnData, { cancelling: boolean }> {
  constructor(
    private repo: Pick<
      AgentConversationRepo,
      | "findInteractiveConversation"
      | "findRunningAgentTurnForCancellation"
      | "reconcileInterruptedAgentTurnUnscoped"
      | "requestAgentTurnCancellation"
    >,
    private entitlements: EntitlementService,
    private backgroundTaskService: BackgroundTaskService,
  ) {
    super();
  }

  @Write({ input: Schema, output: OutputSchema, tx: false })
  async invoke(data: CancelAgentTurnData): Validated<{ cancelling: boolean }> {
    const denied = await this.entitlements.require("agentChat");
    if (denied) return denied;

    const conversation = await this.repo.findInteractiveConversation(data.conversationId);
    if (!conversation) return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    const cancelling = await this.repo.requestAgentTurnCancellation({ conversationId: data.conversationId });
    if (cancelling && !(await this.reconcileTerminatedRun(data.conversationId)))
      await this.wakeSuspendedRun(data.conversationId);

    return { ok: true as const, data: { cancelling } };
  }

  private async reconcileTerminatedRun(conversationId: string): Promise<boolean> {
    const turn = await this.repo.findRunningAgentTurnForCancellation(conversationId);
    if (!turn?.externalRunId) return false;

    let terminal: boolean;
    try {
      terminal = await this.backgroundTaskService.isWorkflowTerminal(turn.externalRunId);
    } catch (error) {
      ErrorReporter.captureException(error, { tags: { kind: "agent-turn-cancel-status" } });
      return false;
    }
    if (!terminal) return false;

    const result = await this.repo.reconcileInterruptedAgentTurnUnscoped({
      turnRequestId: turn.id,
      conversationId: turn.conversationId,
      companyId: turn.companyId,
      userId: turn.userId,
      runId: turn.runId,
      externalRunId: turn.externalRunId,
    });
    return result.reconciled;
  }

  private async wakeSuspendedRun(conversationId: string) {
    const woken = await this.backgroundTaskService.resume(agentApprovalHookToken(conversationId), { cancelled: true });
    if (woken) return;

    await this.backgroundTaskService.resume(agentUiCommandHookToken(conversationId), { cancelled: true });
  }
}
