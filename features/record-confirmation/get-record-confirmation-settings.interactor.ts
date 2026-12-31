import type { Validated } from "@/core/validation/validation.utils";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordConfirmationRepo } from "./record-confirmation.repo";
import type { RecordConfirmationSettings } from "./record-confirmation.schema";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { confirmableChoice, confirmableLists } from "./confirmable-lists";
import { RecordConfirmationSettingsSchema } from "./record-confirmation.schema";

@AllowInDemoMode
@TenantInteractor()
export class GetRecordConfirmationSettingsInteractor extends AuthenticatedInteractor<void, RecordConfirmationSettings> {
  constructor(
    private readonly repo: Pick<RecordConfirmationRepo, "findConfirmationRules">,
    private readonly records: Pick<RecordRepo, "getModel">,
    private readonly policy: Pick<RecordAccessPolicy, "load">,
  ) {
    super();
  }

  @ValidateOutput(RecordConfirmationSettingsSchema)
  async invoke(): Validated<RecordConfirmationSettings> {
    return runInTransaction(
      async () => {
        const [rules, model, policy] = await Promise.all([
          this.repo.findConfirmationRules(),
          this.records.getModel(),
          this.policy.load(),
        ]);
        const lists = confirmableLists(model, policy, rules);
        return { ok: true as const, data: { rules: rules.filter((rule) => confirmableChoice(lists, rule)), lists } };
      },
      { readOnly: true },
    );
  }
}
