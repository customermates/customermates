import type { Validated } from "@/core/validation/validation.utils";
import type { AgentRunnerRepo } from "./agent-runner.repo";
import type { UpdateAgentRunnerData, UpdateAgentRunnerResult } from "./agent-runner.schema";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { toAgentRunnerDto } from "./agent-runner-dto";
import { UpdateAgentRunnerResultSchema, UpdateAgentRunnerSchema } from "./agent-runner.schema";

@TenantInteractor({ resource: Resource.api, manage: "create" })
export class UpdateAgentRunnerInteractor extends AuthenticatedInteractor<
  UpdateAgentRunnerData,
  UpdateAgentRunnerResult
> {
  constructor(
    private readonly repo: Pick<AgentRunnerRepo, "findRunner" | "updateRunnerSettings">,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: UpdateAgentRunnerSchema, output: UpdateAgentRunnerResultSchema, tx: false })
  async invoke(data: UpdateAgentRunnerData): Validated<UpdateAgentRunnerResult> {
    const runner = await this.repo.findRunner(data.id);
    if (!runner || runner.revokedAt || runner.createdById !== this.user.id)
      return failNotFound(CustomErrorCode.agentRunnerNotFound, ["id"]);

    const stored = await this.repo.updateRunnerSettings(runner.id, {
      maxJobMinutes: data.maxJobMinutes,
      outwardToolsOff: data.outwardToolsOff,
    });
    if (!stored) return failNotFound(CustomErrorCode.agentRunnerNotFound, ["id"]);
    return { ok: true, data: { runner: toAgentRunnerDto(stored, this.clock()) } };
  }
}
