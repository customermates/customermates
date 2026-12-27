import type { Data, Validated } from "@/core/validation/validation.utils";
import type { EventService } from "@/features/event/event.service";
import type { LegalAuditRepo } from "./legal-audit.repo";
import type { SubscriptionMoveRepo } from "./subscription-move.repo";

import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { DomainEvent } from "@/features/event/domain-events";
import { isCurrentContractAcceptance, isCurrentContractNotice } from "./legal-audit.schema";
import { pendingSubscriptionMove } from "./subscription-move";
import { currentLegalDocumentVersions } from "@/constants/legal-documents";
import { env } from "@/env";
import { failAuthorization, failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

const Schema = z.object({
  agreeToLegalDocuments: z.literal(true),
  agreeToSubscriptionMove: z.literal(true).optional(),
});
export type AcceptLegalDocumentsData = Data<typeof Schema>;

@TenantInteractor()
export class AcceptLegalDocumentsInteractor extends AuthenticatedInteractor<
  AcceptLegalDocumentsData,
  AcceptLegalDocumentsData
> {
  constructor(
    private auditRepo: LegalAuditRepo,
    private eventService: EventService,
    private moveRepo: Pick<SubscriptionMoveRepo, "getSubscriptionOrThrowUnscoped">,
  ) {
    super();
  }

  @Write({ input: Schema, output: Schema })
  async invoke(data: AcceptLegalDocumentsData): Validated<AcceptLegalDocumentsData> {
    if (env.APP_MODE !== "cloud" || !this.user.role?.isSystemRole)
      return failAuthorization(CustomErrorCode.permissionDenied);

    const records = await this.auditRepo.findLegalEventsUnscoped(this.companyId);
    const move = data.agreeToSubscriptionMove
      ? pendingSubscriptionMove(
          records,
          this.companyId,
          await this.moveRepo.getSubscriptionOrThrowUnscoped(this.companyId),
        )
      : null;
    const contractAccepted = records.some((record) => isCurrentContractAcceptance(record, this.companyId));
    if (contractAccepted && !move) return { ok: true as const, data };

    if (!contractAccepted && !records.some(isCurrentContractNotice))
      return failUnavailable(CustomErrorCode.legalNoticeNotDelivered);

    await this.eventService.publish(DomainEvent.LEGAL_DOCUMENTS_ACCEPTED, {
      entityId: this.companyId,
      payload: {
        versions: currentLegalDocumentVersions(),
        acceptingEmail: this.user.email,
        acceptanceType: "later-update",
        ...(move ? { movedSubscriptionId: move.subscriptionId } : {}),
      },
    });

    return { ok: true as const, data };
  }
}
