import type { Validated } from "@/core/validation/validation.utils";
import type { CountChannelsNeedingActionRepo } from "./count-channels-needing-action.repo";

import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

@AllowInDemoMode
@TenantInteractor()
export class CountChannelsNeedingActionInteractor extends AuthenticatedInteractor<void, number> {
  constructor(private repo: CountChannelsNeedingActionRepo) {
    super();
  }

  @ValidateOutput(z.number())
  async invoke(): Validated<number> {
    return { ok: true as const, data: await this.repo.countAccountsNeedingAction() };
  }
}
