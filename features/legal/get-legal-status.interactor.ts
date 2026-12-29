import type { SubscriptionMoveRoute } from "@/constants/legal-documents";
import type { LegalAuditRepo } from "@/features/legal/legal-audit.repo";
import type { LegalAuditRecord } from "@/features/legal/legal-audit.schema";
import type { SubscriptionMoveRepo } from "@/features/legal/subscription-move.repo";

import { LEGAL_DOCUMENT_VERSIONS, SUBSCRIPTION_MOVE } from "@/constants/legal-documents";
import { UserAccessor } from "@/core/base/user-accessor";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { isCurrentContractAcceptance, isCurrentContractNotice } from "@/features/legal/legal-audit.schema";
import { missingAcceptanceLocks, pendingSubscriptionMove } from "@/features/legal/subscription-move";
import { env } from "@/env";

export type LegalUpdateStatus = {
  contractAccepted: boolean;
  contractNoticeSent: boolean;
  effectiveAt: string | null;
  isSystemAdministrator: boolean;
  mustAccept: boolean;
  subscriptionMove: { company: string; route: SubscriptionMoveRoute; termsVersion: string } | null;
};

const NO_LEGAL_UPDATE: Omit<LegalUpdateStatus, "isSystemAdministrator"> = {
  contractAccepted: false,
  contractNoticeSent: false,
  effectiveAt: null,
  mustAccept: false,
  subscriptionMove: null,
};

@AllowInDemoMode
@TenantInteractor()
export class GetLegalStatusInteractor extends UserAccessor {
  constructor(
    private repo: LegalAuditRepo,
    private moveRepo: SubscriptionMoveRepo,
  ) {
    super();
  }

  async invoke(): Promise<LegalUpdateStatus> {
    const isSystemAdministrator = this.user.role?.isSystemRole === true;
    if (env.APP_MODE !== "cloud") return { ...NO_LEGAL_UPDATE, isSystemAdministrator };

    const records = await this.repo.findLegalEventsUnscoped(this.companyId);
    const contractAccepted = records.some((record) => isCurrentContractAcceptance(record, this.companyId));
    const currentContractNoticeRecords = records.filter(isCurrentContractNotice);
    const contractNoticeSent = currentContractNoticeRecords.length > 0;
    const contractEffectiveAt =
      currentContractNoticeRecords.reduce<{
        createdAt: Date;
        effectiveAt: Date;
      } | null>((current, record) => {
        if (!record.payload?.effectiveAt) return current;

        const effectiveAt = new Date(record.payload.effectiveAt);
        if (Number.isNaN(effectiveAt.getTime())) return current;
        if (current && current.createdAt <= record.createdAt) return current;

        return { createdAt: record.createdAt, effectiveAt };
      }, null)?.effectiveAt ?? null;
    const mustAccept =
      missingAcceptanceLocks() &&
      contractNoticeSent &&
      !contractAccepted &&
      contractEffectiveAt !== null &&
      new Date() >= contractEffectiveAt;

    return {
      contractAccepted,
      contractNoticeSent,
      effectiveAt: contractAccepted ? null : (contractEffectiveAt?.toISOString() ?? null),
      isSystemAdministrator,
      mustAccept,
      subscriptionMove:
        SUBSCRIPTION_MOVE && isSystemAdministrator && (contractAccepted || contractNoticeSent)
          ? await this.subscriptionMove(records)
          : null,
    };
  }

  private async subscriptionMove(records: LegalAuditRecord[]): Promise<LegalUpdateStatus["subscriptionMove"]> {
    const subscription = await this.moveRepo.getSubscriptionOrThrowUnscoped(this.companyId);
    const pending = pendingSubscriptionMove(records, this.companyId, subscription);
    if (!pending) return null;

    const { name } = await this.moveRepo.findCompanyOrThrow();
    return {
      company: name ?? this.user.email,
      route: pending.route,
      termsVersion: LEGAL_DOCUMENT_VERSIONS.terms,
    };
  }
}
