import type { AuthService } from "@/features/auth/auth.service";
import type { PasskeyRepo } from "@/features/passkey/passkey.repo";
import type { RecordConfirmation } from "@/features/records/record-event.schema";
import type { RecordModel } from "@/features/records/record-model.schema";
import type { RecordMutation } from "@/features/records/record-query.schema";
import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordConfirmationRepo } from "./record-confirmation.repo";

import { UserAccessor } from "@/core/base/user-accessor";
import { unwindFailure } from "@/core/validation/failure-unwind";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { passkeyLogin } from "@/features/passkey/passkey-login";
import { PASSKEY_CONFIRMATION_MS } from "@/features/passkey/passkey.schema";
import { decodeRecordValue } from "@/features/records/record-storage";

type TakenChoice = RecordConfirmation["choices"][number];

function holdsOption(value: { kind: string; value?: unknown } | null | undefined, optionId: string): boolean {
  if (value?.kind === "selectList") return Array.isArray(value.value) && value.value.includes(optionId);
  return value?.kind === "select" && value.value === optionId;
}

export class RecordConfirmationService extends UserAccessor {
  constructor(
    private readonly rules: Pick<RecordConfirmationRepo, "findConfirmationRules">,
    private readonly records: Pick<RecordRepo, "getRecordsCompanyWide">,
    private readonly passkeys: Pick<PasskeyRepo, "findConfirmation">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  async confirm(
    mutation: RecordMutation,
    model: RecordModel,
    validateAccess: () => Promise<void>,
  ): Promise<RecordConfirmation | undefined> {
    const choices = await this.takenChoices(mutation, model, validateAccess);
    if (!choices.length) return undefined;

    const now = this.clock();
    const login = await passkeyLogin(this.authService, this.user, now);
    const confirmation =
      login &&
      (await this.passkeys.findConfirmation(login.sessionId, new Date(now.getTime() - PASSKEY_CONFIRMATION_MS)));
    if (!confirmation) throw unwindFailure(CustomErrorCode.recordConfirmationRequired, "conflict");

    return {
      at: confirmation.confirmedAt.toISOString(),
      userId: this.userId,
      passkeyId: confirmation.passkeyId,
      choices,
    };
  }

  private async takenChoices(
    mutation: RecordMutation,
    model: RecordModel,
    validateAccess: () => Promise<void>,
  ): Promise<TakenChoice[]> {
    if (mutation.action !== "create" && mutation.action !== "update" && mutation.action !== "updateMany") return [];
    const rules = await this.rules.findConfirmationRules();
    if (!rules.length) return [];

    const assigned = new Map(
      mutation.fields.flatMap((field) => ("value" in field ? [[field.fieldId, field.value] as const] : [])),
    );
    if (mutation.action === "create") {
      const created = rules.filter((rule) => {
        if (rule.typeId !== mutation.typeId) return false;
        const field = model.fields.find((candidate) => candidate.id === rule.fieldId);
        const starting = field?.behavior.kind === "input" ? field.behavior.defaultValue : null;
        return holdsOption(assigned.has(rule.fieldId) ? assigned.get(rule.fieldId) : starting, rule.optionId);
      });
      if (created.length) await validateAccess();
      return created.map(({ fieldId, optionId }) => ({ fieldId, optionId }));
    }

    const requested = rules.filter((rule) => holdsOption(assigned.get(rule.fieldId), rule.optionId));
    if (!requested.length) return [];
    await validateAccess();

    const refs = mutation.action === "update" ? [mutation.ref] : mutation.targets.map((target) => target.ref);
    const rows = await this.records.getRecordsCompanyWide(refs);
    return requested
      .filter((rule) => {
        const field = model.fields.find((candidate) => candidate.id === rule.fieldId);
        return rows.some((row) => {
          if (!field || row.typeId !== rule.typeId) return false;
          const stored = decodeRecordValue(
            row.values.find((value) => value.fieldId === rule.fieldId),
            field,
          );
          return !(stored.state === "value" && holdsOption(stored.value, rule.optionId));
        });
      })
      .map(({ fieldId, optionId }) => ({ fieldId, optionId }));
  }
}
