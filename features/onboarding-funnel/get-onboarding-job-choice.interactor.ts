import type { Validated } from "@/core/validation/validation.utils";
import type { OnboardingFunnelRepo, OnboardingJobChoice } from "./onboarding-funnel.repo";
import type { OnboardingJob } from "./onboarding-job";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { preselectedOnboardingJob } from "./onboarding-job";

export type OnboardingJobChoiceView = OnboardingJobChoice & { preselectedJob: OnboardingJob };

@TenantInteractor()
export class GetOnboardingJobChoiceInteractor {
  constructor(private readonly repo: OnboardingFunnelRepo) {}

  async invoke(): Validated<OnboardingJobChoiceView> {
    const choice = await this.repo.findOnboardingJobChoice();
    return { ok: true as const, data: { ...choice, preselectedJob: preselectedOnboardingJob(choice) } };
  }
}
