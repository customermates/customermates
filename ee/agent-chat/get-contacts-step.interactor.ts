import type { Validated } from "@/core/validation/validation.utils";
import type { RecordSuggestionSignals } from "./record-suggestion-signals";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";

import { ContactsStepSchema, type ContactsStep } from "./agent-chat.schema";

@AllowInDemoMode
@TenantInteractor()
export class GetContactsStepInteractor extends AuthenticatedInteractor<void, ContactsStep | null> {
  constructor(private recordSignals: RecordSuggestionSignals) {
    super();
  }

  @ValidateOutput(ContactsStepSchema)
  async invoke(): Validated<ContactsStep | null> {
    return { ok: true as const, data: await this.recordSignals.contactsStep() };
  }
}
