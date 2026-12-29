import type { RouteGuardService } from "@/features/auth/route-guard.service";
import type { ActionOutcome } from "@/core/auth/auth-outcome";
import type { OwnListImport } from "@/ee/workspace-setup/own-list-import";
import type { CompleteOnboardingWizardRepo } from "./complete-onboarding-wizard.repo";

import { runWithTenant } from "@/core/decorators/tenant-context";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { WORKSPACE_LANDING_PATH, withWorkspaceHref } from "@/core/navigation/workspace-paths";
import { accountStateRedirect } from "@/features/auth/account-state";
import { redirectTo } from "@/core/auth/auth-outcome";

@SystemInteractor
export class CompleteOnboardingWizardInteractor {
  constructor(
    private repo: CompleteOnboardingWizardRepo,
    private routeGuardService: RouteGuardService,
    private ownListImport: Pick<OwnListImport, "path">,
  ) {}

  async invoke(): ActionOutcome<{ redirectTo: string }> {
    const resolution = await this.routeGuardService.resolveAccountState();
    if (resolution.state !== "onboarding") return redirectTo(accountStateRedirect(resolution.state) ?? "/");
    const user = resolution.user;
    if (!user) return redirectTo("/auth/signin");

    return runWithTenant(user, async () => {
      const importPath = await this.ownListImport.path();
      await this.repo.markOnboardingWizardCompleted({ userId: user.id });
      return {
        ok: true as const,
        data: { redirectTo: withWorkspaceHref(importPath ?? WORKSPACE_LANDING_PATH, user.company?.slug) },
      };
    });
  }
}
