import type { Validated } from "@/core/validation/validation.utils";
import type { AuthService } from "@/features/auth/auth.service";
import type { EventService } from "@/features/event/event.service";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordConfirmationRepo } from "./record-confirmation.repo";
import type { RemoveRecordConfirmationRuleData } from "./record-confirmation.schema";

import { z } from "zod";

import { Resource } from "@/generated/prisma";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { failAuthorization, failNotFound } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { DomainEvent } from "@/features/event/domain-events";
import { passkeyLogin } from "@/features/passkey/passkey-login";

import { confirmableChoice, confirmableChoiceName, confirmableLists } from "./confirmable-lists";
import { RemoveRecordConfirmationRuleSchema } from "./record-confirmation.schema";

@TenantInteractor({ resource: Resource.company, manage: "update" })
export class RemoveRecordConfirmationRuleInteractor extends AuthenticatedInteractor<
  RemoveRecordConfirmationRuleData,
  string
> {
  constructor(
    private readonly repo: Pick<RecordConfirmationRepo, "removeConfirmationRule">,
    private readonly records: Pick<RecordRepo, "getModel">,
    private readonly policy: Pick<RecordAccessPolicy, "load">,
    private readonly authService: Pick<AuthService, "getInteractiveSession">,
    private readonly events: EventService,
    private readonly clock: () => Date = () => new Date(),
  ) {
    super();
  }

  @Write({ input: RemoveRecordConfirmationRuleSchema, output: z.string() })
  async invoke({ id }: RemoveRecordConfirmationRuleData): Validated<string> {
    const login = await passkeyLogin(this.authService, this.user, this.clock());
    if (!login) return failAuthorization(CustomErrorCode.permissionDenied);

    const rule = await this.repo.removeConfirmationRule(id);
    if (!rule) return failNotFound(CustomErrorCode.recordConfirmationChoiceNotFound);

    const lists = confirmableLists(await this.records.getModel(), await this.policy.load(), [rule]);
    await this.events.publish(DomainEvent.RECORD_CONFIRMATION_DELETED, {
      entityId: id,
      payload: { name: confirmableChoiceName(confirmableChoice(lists, rule)) },
    });
    return { ok: true as const, data: id };
  }
}
