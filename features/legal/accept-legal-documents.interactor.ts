import type { Data, Validated } from "@/core/validation/validation.utils";
import type { EventService } from "@/features/event/event.service";
import type { LegalAuditRepo } from "./legal-audit.repo";

import { z } from "zod";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { DomainEvent } from "@/features/event/domain-events";
import { isCurrentContractAcceptance, isCurrentContractNotice } from "./legal-audit.schema";
import { currentLegalDocumentVersions } from "@/constants/legal-documents";
import { env } from "@/env";
import { failAuthorization, failUnavailable } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";

const Schema = z.object({
  agreeToLegalDocuments: z.literal(true),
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
  ) {
    super();
  }

  @Write({ input: Schema, output: Schema })
  async invoke(data: AcceptLegalDocumentsData): Validated<AcceptLegalDocumentsData> {
    if (env.APP_MODE !== "cloud" || !this.user.role?.isSystemRole)
      return failAuthorization(CustomErrorCode.permissionDenied);

    const records = await this.auditRepo.findLegalEventsUnscoped(this.companyId);
    if (records.some((record) => isCurrentContractAcceptance(record, this.companyId)))
      return { ok: true as const, data };

    if (!records.some(isCurrentContractNotice)) return failUnavailable(CustomErrorCode.legalNoticeNotDelivered);

    await this.eventService.publish(DomainEvent.LEGAL_DOCUMENTS_ACCEPTED, {
      entityId: this.companyId,
      payload: {
        versions: currentLegalDocumentVersions(),
        acceptingEmail: this.user.email,
        acceptanceType: "later-update",
      },
    });

    return { ok: true as const, data };
  }
}
