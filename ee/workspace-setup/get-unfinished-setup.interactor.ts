import type { PermissionService } from "@/core/base/permission.service";
import type { Validated } from "@/core/validation/validation.utils";
import type { WorkspaceSetupRepo } from "./workspace-setup.repo";

import { Action, Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { UnfinishedSetupSchema, unfinishedSetup, type UnfinishedSetup } from "./unfinished-setup";
import { workspaceSetupUnavailability } from "./workspace-setup-availability";

@AllowInDemoMode
@TenantInteractor()
export class GetUnfinishedSetupInteractor extends AuthenticatedInteractor<void, UnfinishedSetup | null> {
  constructor(
    private repo: Pick<WorkspaceSetupRepo, "findCurrent">,
    private permissions: Pick<PermissionService, "has">,
  ) {
    super();
  }

  @ValidateOutput(UnfinishedSetupSchema)
  async invoke(): Validated<UnfinishedSetup | null> {
    if (workspaceSetupUnavailability() || !this.permissions.has(Resource.dataModel, Action.update))
      return { ok: true as const, data: null };
    const setup = await this.repo.findCurrent();
    return { ok: true as const, data: setup && unfinishedSetup(setup, new Date()) };
  }
}
