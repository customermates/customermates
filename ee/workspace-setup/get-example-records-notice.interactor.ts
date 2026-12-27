import type { Validated } from "@/core/validation/validation.utils";
import type { ExampleRecordsService } from "./example-records.service";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { ExampleRecordsNoticeSchema, type ExampleRecordsNotice } from "./example-record.schema";

@AllowInDemoMode
@TenantInteractor()
export class GetExampleRecordsNoticeInteractor extends AuthenticatedInteractor<void, ExampleRecordsNotice | null> {
  constructor(private examples: Pick<ExampleRecordsService, "notice">) {
    super();
  }

  @ValidateOutput(ExampleRecordsNoticeSchema)
  async invoke(): Validated<ExampleRecordsNotice | null> {
    const data = await runInTransaction(() => this.examples.notice(), { readOnly: true });
    return { ok: true as const, data };
  }
}
