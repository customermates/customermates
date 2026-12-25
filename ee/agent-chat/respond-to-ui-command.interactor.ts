import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { type Data, type Validated } from "@/core/validation/validation.utils";
import type { EntitlementService } from "@/ee/subscription/entitlement.service";

import type { AgentConversationRepo } from "./agent-conversation.repo";
import { agentUiCommandHookToken } from "./agent-ui-command";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { BackgroundTaskService } from "@/core/utils/background-task.service";

const Schema = z.object({
  conversationId: z.uuid(),
  commandId: z.string().min(1).max(200),
  name: z.enum(["navigate", "highlight_element", "start_tour"]),
  ok: z.boolean(),
  result: z.string().min(1).max(1000),
});

export type RespondToUiCommandData = Data<typeof Schema>;

const OutputSchema = z.object({
  resolved: z.literal(true),
  resumed: z.boolean(),
});

@TenantInteractor()
export class RespondToUiCommandInteractor extends AuthenticatedInteractor<
  RespondToUiCommandData,
  { resolved: true; resumed: boolean }
> {
  constructor(
    private repo: Pick<AgentConversationRepo, "findInteractiveConversation" | "recordUiCommandResult">,
    private entitlements: EntitlementService,
    private backgroundTaskService: BackgroundTaskService,
  ) {
    super();
  }

  @Write({ input: Schema, output: OutputSchema, tx: false })
  async invoke(data: RespondToUiCommandData): Validated<{ resolved: true; resumed: boolean }> {
    const denied = await this.entitlements.require("agentChat");
    if (denied) return denied;

    const conversation = await this.repo.findInteractiveConversation(data.conversationId);
    if (!conversation) return failNotFound(CustomErrorCode.agentConversationNotFound, ["conversationId"]);

    await this.repo.recordUiCommandResult(data);
    const resumed = await this.backgroundTaskService.resume(agentUiCommandHookToken(data.conversationId), {
      commandId: data.commandId,
    });

    return { ok: true as const, data: { resolved: true, resumed } };
  }
}
