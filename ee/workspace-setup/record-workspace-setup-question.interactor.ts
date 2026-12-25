import type { Validated } from "@/core/validation/validation.utils";
import type { WorkspaceSetupRepo } from "./workspace-setup.repo";
import type { RecordWorkspaceSetupQuestionData } from "./workspace-setup-input.schema";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { SETUP_QUESTION_IDS } from "@/features/workspace-setup/setup-interview";

import { RecordWorkspaceSetupQuestionSchema } from "./workspace-setup-input.schema";

@TenantInteractor({ resource: Resource.dataModel, manage: "update" })
export class RecordWorkspaceSetupQuestionInteractor extends AuthenticatedInteractor<
  RecordWorkspaceSetupQuestionData,
  { recorded: boolean }
> {
  constructor(private repo: Pick<WorkspaceSetupRepo, "mutate">) {
    super();
  }

  @Write({ input: RecordWorkspaceSetupQuestionSchema, tx: false })
  async invoke({ setupId, question }: RecordWorkspaceSetupQuestionData): Validated<{ recorded: boolean }> {
    const position = SETUP_QUESTION_IDS.indexOf(question);
    const recorded = await this.repo.mutate(setupId, ({ status, interview }) => {
      const { reachedQuestion } = interview;
      const further = reachedQuestion === null || position > SETUP_QUESTION_IDS.indexOf(reachedQuestion);
      return status === "interview" && further ? { interview: { ...interview, reachedQuestion: question } } : null;
    });
    if (!recorded) return failNotFound(CustomErrorCode.workspaceSetupNotFound, ["setupId"]);
    return { ok: true, data: { recorded: recorded.changed } };
  }
}
