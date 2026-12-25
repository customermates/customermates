import type { Validated } from "@/core/validation/validation.utils";
import type { OnboardingFunnelRepo } from "./onboarding-funnel.repo";

import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";

@TenantInteractor()
export class RecordAgentConnectedInteractor {
  constructor(private readonly repo: OnboardingFunnelRepo) {}

  async invoke(): Validated<{ recorded: boolean }> {
    const recorded = await this.repo.recordFunnelEvent({ type: "agentConnected", occurredAt: new Date() });
    return { ok: true as const, data: { recorded } };
  }
}
