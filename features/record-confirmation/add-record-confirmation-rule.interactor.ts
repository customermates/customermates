import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { EventService } from "@/features/event/event.service";
import type { PasskeyRepo } from "@/features/passkey/passkey.repo";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordConfirmationRepo } from "./record-confirmation.repo";
import type { AddRecordConfirmationRuleData, RecordConfirmationRule } from "./record-confirmation.schema";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { failAuthorization, failConflict, failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DomainEvent } from "@/features/event/domain-events";
import { passkeyLogin } from "@/features/passkey/passkey-login";

import { confirmableChoice, confirmableChoiceName, confirmableLists } from "./confirmable-lists";
import {
  AddRecordConfirmationRuleSchema,
  PASSKEYS_BEFORE_A_RULE,
  RECORD_CONFIRMATION_RULE_LIMIT,
  RecordConfirmationRuleSchema,
} from "./record-confirmation.schema";

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class AddRecordConfirmationRuleInteractor extends AuthenticatedInteractor<
  AddRecordConfirmationRuleData,
  RecordConfirmationRule
> {
  constructor(
    private readonly repo: Pick<RecordConfirmationRepo, "findConfirmationRules" | "addConfirmationRule">,
    private readonly records: Pick<RecordRepo, "getModel">,
    private readonly policy: Pick<RecordAccessPolicy, "load">,
    private readonly passkeys: Pick<PasskeyRepo, "findPasskeysOfLogin">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly events: EventService,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: AddRecordConfirmationRuleSchema, output: RecordConfirmationRuleSchema })
  async invoke(data: AddRecordConfirmationRuleData): Validated<RecordConfirmationRule> {
    const login = await passkeyLogin(this.authService, this.user, this.clock());
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);

    const passkeys = await this.passkeys.findPasskeysOfLogin(login.authUserId);
    if (passkeys.length < PASSKEYS_BEFORE_A_RULE) return failConflict(CustomErrorCode.recordConfirmationTwoPasskeys);

    const rules = await this.repo.findConfirmationRules();
    const model = await this.records.getModel();
    const choice = confirmableChoice(confirmableLists(model, await this.policy.load(), []), data);
    if (!choice) return failNotFound(CustomErrorCode.recordConfirmationChoiceNotFound, ["optionId"]);

    const protectedLists = confirmableLists(model, { canReadType: () => true }, rules);
    if (rules.filter((rule) => confirmableChoice(protectedLists, rule)).length >= RECORD_CONFIRMATION_RULE_LIMIT) {
      return failConflict(CustomErrorCode.recordConfirmationLimitReached, [], {
        limit: RECORD_CONFIRMATION_RULE_LIMIT,
      });
    }

    const rule = await this.repo.addConfirmationRule(data);
    if (!rule) return failConflict(CustomErrorCode.recordConfirmationExists, ["optionId"]);

    await this.events.publish(DomainEvent.RECORD_CONFIRMATION_CREATED, {
      entityId: rule.id,
      payload: { name: confirmableChoiceName(choice) },
    });
    return { ok: true as const, data: rule };
  }
}
