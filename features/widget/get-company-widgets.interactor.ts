import type { Validated } from "@/core/validation/validation.utils";
import type { GetCompanyWidgetsRepo } from "./get-company-widgets.repo";
import type { CompanyWidget } from "./widget.schema";

import { CompanyWidgetsResultSchema } from "./widget.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

@AllowInDemoMode
@TenantInteractor()
export class GetCompanyWidgetsInteractor extends AuthenticatedInteractor<void, { widgets: CompanyWidget[] }> {
  constructor(private repo: GetCompanyWidgetsRepo) {
    super();
  }

  @ValidateOutput(CompanyWidgetsResultSchema)
  async invoke(): Validated<{ widgets: CompanyWidget[] }> {
    return { ok: true as const, data: { widgets: await this.repo.getCompanyWidgets() } };
  }
}
