import type { EmailService } from "@/features/email/email.service";
import type { EventService } from "@/features/event/event.service";
import type { LegalDocument, LegalDocumentVersions } from "@/constants/legal-documents";
import type { AppLocale } from "@/i18n/locale-registry";
import type { LegalNoticeRecipient, SendLegalDocumentNoticesRepo } from "./send-legal-document-notices.repo";

import BackupProviderNotice from "@/components/emails/backup-provider-notice";
import LegalDocumentNoticeContract from "@/components/emails/legal-document-notice-contract";
import LegalDocumentNoticeInformation from "@/components/emails/legal-document-notice-information";
import { getEmailLayoutCopy } from "@/components/emails/base/email-layout-copy";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { DAY_MS } from "@/core/utils/date";
import {
  BACKUP_PROVIDER_NOTICE_VERSION,
  CONTRACT_LEGAL_DOCUMENTS,
  INFORMATION_LEGAL_DOCUMENTS,
  LEGAL_DOCUMENT_VERSIONS,
  SUPPLIER_SUBPROCESSOR_OBJECTION_DEADLINE,
  currentLegalDocumentVersions,
  hasCurrentLegalDocumentVersions,
} from "@/constants/legal-documents";
import { DomainEvent } from "@/features/event/domain-events";
import { hasValidLegalNoticeEffectiveAt, type LegalAuditRecord } from "@/features/legal/legal-audit.schema";
import type { LegalAuditRepo } from "@/features/legal/legal-audit.repo";
import { missingAcceptanceLocks } from "@/features/legal/subscription-move";
import { getTranslator } from "@/i18n/get-translator";
import { buildLocalePath } from "@/i18n/locale-paths";
import { resolveUserFormattingTag, resolveUserLocale } from "@/i18n/user-locale";
import { env } from "@/env";

const BACKUP_PROVIDER_NOTICE_DAYS = 30;

type VersionEvidence = {
  createdAt: Date;
  versions: LegalDocumentVersions;
};

type LegalNoticePlan = {
  companyId: string;
  recipient: LegalNoticeRecipient;
  changedDocuments: LegalDocument[];
  effectiveAt: string | null;
  includesContract: boolean;
  subprocessorEffectiveAt: string | null;
  announcesBackupProvider: boolean;
};

type LegalNoticeDelivery = {
  plan: LegalNoticePlan;
  riders: LegalNoticePlan[];
};

@SystemInteractor
export class SendLegalDocumentNoticesInteractor {
  constructor(
    private recipientRepo: SendLegalDocumentNoticesRepo,
    private auditRepo: LegalAuditRepo,
    private emailService: EmailService,
    private eventService: EventService,
  ) {}

  async invoke(): Promise<void> {
    if (env.APP_MODE !== "cloud") return;

    const now = new Date();
    const recipients = await this.recipientRepo.findActiveLegalNoticeRecipientsUnscoped();
    const recipientsByCompany = new Map<string, LegalNoticeRecipient[]>();

    for (const recipient of recipients) {
      const companyRecipients = recipientsByCompany.get(recipient.companyId) ?? [];
      companyRecipients.push(recipient);
      recipientsByCompany.set(recipient.companyId, companyRecipients);
    }

    const plans: LegalNoticePlan[] = [];
    for (const [companyId, companyRecipients] of recipientsByCompany) {
      plans.push(
        ...(await this.planCompanyNotices(
          companyId,
          companyRecipients.sort((a, b) => Number(b.isSystemAdministrator) - Number(a.isSystemAdministrator)),
          now,
          SUPPLIER_SUBPROCESSOR_OBJECTION_DEADLINE,
        )),
      );
    }

    for (const delivery of this.deliveries(plans)) await this.deliver(delivery);
  }

  private deliveries(plans: LegalNoticePlan[]): LegalNoticeDelivery[] {
    const isPersonalPrivacyNotice = (plan: LegalNoticePlan) =>
      plan.changedDocuments.length === 1 && plan.changedDocuments[0] === "privacy";
    const loginOf = (plan: LegalNoticePlan) => plan.recipient.email.toLowerCase();
    const privacyCarriers = new Map<string, LegalNoticeDelivery>();
    const deliveries = new Map<LegalNoticePlan, LegalNoticeDelivery>();
    const announcements = new Map<string, LegalNoticeDelivery>();

    for (const plan of plans.filter((candidate) => !isPersonalPrivacyNotice(candidate))) {
      const announcementKey = plan.announcesBackupProvider ? `${loginOf(plan)} ${plan.effectiveAt}` : null;
      const announcement = announcementKey ? announcements.get(announcementKey) : null;
      if (announcement) {
        announcement.riders.push(plan);
        continue;
      }
      const delivery: LegalNoticeDelivery = { plan, riders: [] };
      if (announcementKey) announcements.set(announcementKey, delivery);
      deliveries.set(plan, delivery);
      if (plan.changedDocuments.includes("privacy") && !privacyCarriers.has(loginOf(plan)))
        privacyCarriers.set(loginOf(plan), delivery);
    }

    for (const plan of plans.filter(isPersonalPrivacyNotice)) {
      const carrier = privacyCarriers.get(loginOf(plan));
      if (carrier) {
        carrier.riders.push(plan);
        continue;
      }
      const delivery: LegalNoticeDelivery = { plan, riders: [] };
      deliveries.set(plan, delivery);
      privacyCarriers.set(loginOf(plan), delivery);
    }

    return plans.flatMap((plan) => deliveries.get(plan) ?? []);
  }

  private async planCompanyNotices(
    companyId: string,
    recipients: LegalNoticeRecipient[],
    now: Date,
    configuredSupplierDeadline: string | null,
  ): Promise<LegalNoticePlan[]> {
    const plans: LegalNoticePlan[] = [];
    const records = await this.auditRepo.findLegalEventsUnscoped(companyId);
    const contractAccepted = records.some(
      (record) =>
        record.event === DomainEvent.LEGAL_DOCUMENTS_ACCEPTED &&
        record.entityId === companyId &&
        hasCurrentLegalDocumentVersions(record.payload?.versions, CONTRACT_LEGAL_DOCUMENTS),
    );
    let contractEffectiveAt = this.findCurrentNoticeDeadline(records, CONTRACT_LEGAL_DOCUMENTS);
    let subprocessorEffectiveAt =
      configuredSupplierDeadline === null ? this.findCurrentNoticeDeadline(records, ["subprocessors"]) : null;
    let backupProviderStartsAt = this.findCurrentNoticeDeadline(records, ["subprocessors"]);
    const announcesBackupProvider =
      BACKUP_PROVIDER_NOTICE_VERSION === LEGAL_DOCUMENT_VERSIONS.subprocessors &&
      (backupProviderStartsAt === null || new Date(backupProviderStartsAt) > now);

    for (const recipient of recipients) {
      const changed = this.getChangedDocuments(records, companyId, recipient, contractAccepted);
      const { contractDocuments } = changed;
      let { informationDocuments } = changed;

      if (announcesBackupProvider && informationDocuments.includes("subprocessors")) {
        backupProviderStartsAt ??= new Date(now.getTime() + BACKUP_PROVIDER_NOTICE_DAYS * DAY_MS).toISOString();
        informationDocuments = informationDocuments.filter((document) => document !== "subprocessors");
        plans.push({
          companyId,
          recipient,
          changedDocuments: ["subprocessors"],
          effectiveAt: backupProviderStartsAt,
          includesContract: false,
          subprocessorEffectiveAt: backupProviderStartsAt,
          announcesBackupProvider: true,
        });
      }

      const changedDocuments = [...contractDocuments, ...informationDocuments];
      if (changedDocuments.length === 0) continue;

      const includesContract = contractDocuments.length > 0;
      const includesSubprocessors = informationDocuments.includes("subprocessors");
      let effectiveAt: string | null = null;

      if (includesContract) {
        contractEffectiveAt ??= new Date(now.getTime() + 14 * DAY_MS).toISOString();
        effectiveAt = contractEffectiveAt;
        if (includesSubprocessors) {
          subprocessorEffectiveAt ??= this.resolveSupplierSubprocessorObjectionDeadline(
            now,
            configuredSupplierDeadline,
          );
        }
      } else if (includesSubprocessors) {
        subprocessorEffectiveAt ??= this.resolveSupplierSubprocessorObjectionDeadline(now, configuredSupplierDeadline);
        effectiveAt = subprocessorEffectiveAt;
      }

      plans.push({
        companyId,
        recipient,
        changedDocuments,
        effectiveAt,
        includesContract,
        subprocessorEffectiveAt: includesSubprocessors ? subprocessorEffectiveAt : null,
        announcesBackupProvider: false,
      });
    }

    return plans;
  }

  private async deliver({ plan, riders }: LegalNoticeDelivery): Promise<void> {
    const locale = resolveUserLocale(plan.recipient);
    const formattingTag = resolveUserFormattingTag(plan.recipient, locale);
    const email = plan.announcesBackupProvider
      ? await this.buildBackupProviderEmail(plan, locale, formattingTag)
      : await this.buildEmail(plan, locale, formattingTag);

    const accepted = await this.emailService.send(email);
    if (!accepted) return;

    for (const notice of [plan, ...riders]) await this.recordNotice(notice);
  }

  private async recordNotice(plan: LegalNoticePlan): Promise<void> {
    await this.eventService.publish(
      DomainEvent.LEGAL_NOTICE_SENT,
      {
        entityId: plan.recipient.id,
        payload: {
          versions: currentLegalDocumentVersions(),
          changedDocuments: plan.changedDocuments,
          recipientEmail: plan.recipient.email,
          effectiveAt: plan.effectiveAt,
        },
      },
      { systemCompanyId: plan.companyId, systemUserId: plan.recipient.id },
    );
  }

  private resolveSupplierSubprocessorObjectionDeadline(now: Date, configuredDeadline: string | null): string {
    if (configuredDeadline === null) return new Date(now.getTime() + 14 * DAY_MS).toISOString();

    const deadline = new Date(configuredDeadline);
    if (Number.isNaN(deadline.getTime())) throw new Error("The supplier subprocessor objection deadline is invalid");
    if (deadline <= now) throw new Error("The supplier subprocessor objection deadline must be in the future");
    return deadline.toISOString();
  }

  private getBaselineVersion(
    records: LegalAuditRecord[],
    companyId: string,
    recipientId: string,
    document: LegalDocument,
    kind: "contract" | "information",
  ): string | null {
    const latestEvidence = records.reduce<VersionEvidence | null>((latest, record) => {
      let versions: LegalDocumentVersions | null = null;

      if (kind === "contract") {
        if (record.event === DomainEvent.LEGAL_DOCUMENTS_ACCEPTED && record.entityId === companyId && record.payload)
          versions = record.payload.versions;
        else if (
          record.event === DomainEvent.LEGAL_NOTICE_SENT &&
          record.entityId === recipientId &&
          record.payload?.changedDocuments.includes(document) &&
          hasValidLegalNoticeEffectiveAt(record.payload)
        )
          versions = record.payload.versions;
      } else if (
        record.event === DomainEvent.LEGAL_DOCUMENTS_ACCEPTED &&
        record.userId === recipientId &&
        record.payload?.acceptanceType === "initial-onboarding"
      )
        versions = record.payload.versions;
      else if (
        record.event === DomainEvent.LEGAL_NOTICE_SENT &&
        record.entityId === recipientId &&
        record.payload?.changedDocuments.includes(document) &&
        (document !== "subprocessors" || hasValidLegalNoticeEffectiveAt(record.payload))
      )
        versions = record.payload.versions;

      if (!versions || (latest && latest.createdAt >= record.createdAt)) return latest;
      return { createdAt: record.createdAt, versions };
    }, null);

    return latestEvidence?.versions[document] ?? null;
  }

  private findCurrentNoticeDeadline(records: LegalAuditRecord[], documents: readonly LegalDocument[]): string | null {
    const earliest = records.reduce<{
      createdAt: Date;
      effectiveAt: string;
    } | null>((current, record) => {
      if (
        record.event !== DomainEvent.LEGAL_NOTICE_SENT ||
        !hasCurrentLegalDocumentVersions(record.payload?.versions, documents) ||
        record.payload?.changedDocuments.some((document) => documents.includes(document)) !== true ||
        !hasValidLegalNoticeEffectiveAt(record.payload)
      )
        return current;

      const effectiveAt = new Date(record.payload.effectiveAt);
      if (current && current.createdAt <= record.createdAt) return current;

      return {
        createdAt: record.createdAt,
        effectiveAt: effectiveAt.toISOString(),
      };
    }, null);

    return earliest?.effectiveAt ?? null;
  }

  private getChangedDocuments(
    records: LegalAuditRecord[],
    companyId: string,
    recipient: LegalNoticeRecipient,
    contractAccepted: boolean,
  ): {
    contractDocuments: LegalDocument[];
    informationDocuments: LegalDocument[];
  } {
    const contractDocuments =
      recipient.isSystemAdministrator && !contractAccepted
        ? CONTRACT_LEGAL_DOCUMENTS.filter(
            (document) =>
              this.getBaselineVersion(records, companyId, recipient.id, document, "contract") !==
              LEGAL_DOCUMENT_VERSIONS[document],
          )
        : [];
    const relevantInformationDocuments = recipient.isSystemAdministrator
      ? INFORMATION_LEGAL_DOCUMENTS
      : (["privacy"] as const);
    const informationDocuments = relevantInformationDocuments.filter((document) => {
      const baseline = this.getBaselineVersion(records, companyId, recipient.id, document, "information");
      if (baseline !== null) return baseline !== LEGAL_DOCUMENT_VERSIONS[document];
      return recipient.createdAt.toISOString().slice(0, 10) <= LEGAL_DOCUMENT_VERSIONS[document];
    });

    return {
      contractDocuments: [...contractDocuments],
      informationDocuments: [...informationDocuments],
    };
  }

  private async buildEmail(plan: LegalNoticePlan, locale: AppLocale, formattingTag: string) {
    const Email = plan.includesContract ? LegalDocumentNoticeContract : LegalDocumentNoticeInformation;
    const t = await getTranslator(locale, "LegalDocumentNotice");
    const layoutCopy = await getEmailLayoutCopy(locale);
    const workspaceSpecific = plan.includesContract || plan.changedDocuments.includes("subprocessors");
    const workspace = workspaceSpecific ? plan.recipient.companyName : null;
    const subject = plan.includesContract
      ? workspace
        ? t("contractSubjectNamed", { workspace })
        : t("contractSubject")
      : workspace
        ? t("informationSubjectNamed", { workspace })
        : t("informationSubject");
    const body = plan.includesContract
      ? workspace
        ? t("contractBodyNamed", { workspace })
        : t("contractBody")
      : workspace
        ? t("informationBodyNamed", { workspace })
        : t("informationBody");
    const documents = plan.changedDocuments.map((document) => ({
      name: t(`documents.${document}`),
      version: this.formatDate(LEGAL_DOCUMENT_VERSIONS[document], formattingTag),
      liveUrl: `${env.BASE_URL}/${document}`,
    }));
    const deadline = plan.effectiveAt ? this.formatDate(plan.effectiveAt, formattingTag) : null;
    const hasSubprocessorObjection = plan.changedDocuments.includes("subprocessors");
    const objections = [
      ...(plan.includesContract
        ? [missingAcceptanceLocks() ? t("contractObjection") : t("contractObjectionWithoutLock")]
        : []),
      ...(hasSubprocessorObjection
        ? [
            plan.includesContract && plan.subprocessorEffectiveAt && plan.subprocessorEffectiveAt !== plan.effectiveAt
              ? t("subprocessorObjectionWithDeadline", {
                  deadline: this.formatDate(plan.subprocessorEffectiveAt, formattingTag),
                })
              : t("subprocessorObjection"),
          ]
        : []),
    ];

    return {
      to: plan.recipient.email,
      subject,
      react: Email({
        body,
        deadline,
        deadlineLabel: plan.includesContract ? t("contractDeadlineLabel") : t("subprocessorDeadlineLabel"),
        documents,
        greeting: t("greeting", { firstName: plan.recipient.firstName }),
        locale,
        layoutCopy,
        objections,
        signoff: t("signoff"),
        subject,
        title: plan.includesContract ? t("contractTitle") : t("informationTitle"),
      }),
    };
  }

  private async buildBackupProviderEmail(plan: LegalNoticePlan, locale: AppLocale, formattingTag: string) {
    if (!plan.effectiveAt) throw new Error("The backup provider notice needs its start date");

    const t = await getTranslator(locale, "BackupProviderNotice");
    const date = this.formatDate(plan.effectiveAt, formattingTag);
    const listUrl = `${env.BASE_URL}${buildLocalePath(locale, "/subprocessors")}`;
    const listLabel = listUrl.replace(/^https?:\/\//, "");
    const subject = t("subject", { date });

    return {
      to: plan.recipient.email,
      subject,
      react: BackupProviderNotice({
        copies: t("copies", { url: listLabel }),
        greeting: t("greeting", { firstName: plan.recipient.firstName }),
        layoutCopy: await getEmailLayoutCopy(locale),
        listLabel,
        listUrl,
        locale,
        objection: t("objection", { date }),
        signoff: t("signoff"),
        start: t("start", { date }),
        subject,
      }),
    };
  }

  private formatDate(value: string, formattingTag: string): string {
    return new Intl.DateTimeFormat(formattingTag, {
      dateStyle: "long",
      timeZone: "UTC",
    }).format(new Date(value));
  }
}
