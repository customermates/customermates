import type {
  FailedPublicFormSubmission,
  NewPublicFormSubmission,
  PublicFormCreate,
  PublicFormDuplicates,
  PublicFormFailures,
  PublicFormPatch,
  PublicFormRepo,
  StoredPublicForm,
} from "./public-form.repo";
import type { PublicFormLookup, PublicFormLookupRepo } from "./public-form-lookup.repo";

import { DUPLICATE_SUBMISSION_OUTCOME, FAILED_SUBMISSION_OUTCOME } from "./public-form.repo";
import { storedSubmissionAnswers } from "./public-form-answers";

import { TenantRepository } from "@/core/base/tenant-repository";
import { BypassTenantGuard } from "@/core/decorators/bypass-tenant.decorator";
import { Transaction } from "@/core/decorators/transaction.decorator";

const FORM_SELECT = {
  id: true,
  typeId: true,
  name: true,
  createdById: true,
  enabled: true,
  config: true,
  consentVersion: true,
  submissionCount: true,
  lastSubmittedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class PrismaPublicFormRepo extends TenantRepository implements PublicFormRepo, PublicFormLookupRepo {
  findForm(id: string): Promise<StoredPublicForm | null> {
    return this.prisma.publicForm.findFirst({ where: { id, companyId: this.companyId }, select: FORM_SELECT });
  }

  findFormOfType(typeId: string): Promise<StoredPublicForm | null> {
    return this.prisma.publicForm.findFirst({ where: { typeId, companyId: this.companyId }, select: FORM_SELECT });
  }

  listForms(typeId?: string): Promise<StoredPublicForm[]> {
    return this.prisma.publicForm.findMany({
      where: { companyId: this.companyId, ...(typeId ? { typeId } : {}) },
      select: FORM_SELECT,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  createForm(data: PublicFormCreate): Promise<StoredPublicForm> {
    return this.prisma.publicForm.create({
      data: {
        companyId: this.companyId,
        typeId: data.typeId,
        name: data.name,
        enabled: data.enabled,
        config: data.config,
        createdById: this.userId,
      },
      select: FORM_SELECT,
    });
  }

  updateForm(id: string, patch: PublicFormPatch): Promise<StoredPublicForm> {
    return this.prisma.publicForm.update({
      where: { id, companyId: this.companyId },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.enabled === undefined
          ? {}
          : patch.enabled
            ? { enabled: true, createdById: this.userId }
            : { enabled: false }),
        ...(patch.config === undefined ? {} : { config: patch.config }),
        ...(patch.consentVersion === undefined ? {} : { consentVersion: patch.consentVersion }),
      },
      select: FORM_SELECT,
    });
  }

  countSubmissionsSince(since: Date): Promise<number> {
    return this.prisma.publicFormSubmission.count({
      where: { companyId: this.companyId, createdAt: { gte: since }, outcome: { not: FAILED_SUBMISSION_OUTCOME } },
    });
  }

  async recordFailedSubmission(submission: FailedPublicFormSubmission): Promise<void> {
    await this.prisma.publicFormSubmission.createMany({
      data: [
        {
          id: submission.id,
          companyId: this.companyId,
          formId: submission.formId,
          outcome: FAILED_SUBMISSION_OUTCOME,
          personRecordId: submission.personRecordId,
          ipHash: submission.ipHash,
          locale: submission.locale,
        },
      ],
      skipDuplicates: true,
    });
  }

  async failedSubmissionsSince(formId: string, since: Date): Promise<PublicFormFailures> {
    const failed = await this.prisma.publicFormSubmission.aggregate({
      where: { companyId: this.companyId, formId, outcome: FAILED_SUBMISSION_OUTCOME, createdAt: { gte: since } },
      _count: { _all: true },
      _max: { createdAt: true },
    });
    return { count: failed._count._all, lastAt: failed._max.createdAt };
  }

  async duplicateSubmissionsSince(formId: string, since: Date, limit: number): Promise<PublicFormDuplicates> {
    const where = {
      companyId: this.companyId,
      formId,
      outcome: DUPLICATE_SUBMISSION_OUTCOME,
      createdAt: { gte: since },
    };
    const [count, rows] = await Promise.all([
      this.prisma.publicFormSubmission.count({ where }),
      this.prisma.publicFormSubmission.findMany({
        where,
        select: { id: true, createdAt: true, recordId: true, answers: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: limit,
      }),
    ]);
    return {
      count,
      items: rows.map((row) => ({ ...row, answers: storedSubmissionAnswers(row.answers) })),
    };
  }

  async workspaceName(): Promise<string | null> {
    const company = await this.prisma.company.findUnique({ where: { id: this.companyId }, select: { name: true } });
    return company?.name ?? null;
  }

  countFormSubmissionsSince(formId: string, since: Date, ipHash?: string): Promise<number> {
    return this.prisma.publicFormSubmission.count({
      where: { companyId: this.companyId, formId, createdAt: { gte: since }, ...(ipHash ? { ipHash } : {}) },
    });
  }

  async hasSubmission(formId: string, id: string): Promise<boolean> {
    const found = await this.prisma.publicFormSubmission.count({ where: { id, companyId: this.companyId, formId } });
    return found > 0;
  }

  @Transaction
  async recordSubmission(submission: NewPublicFormSubmission): Promise<boolean> {
    const { count } = await this.prisma.publicFormSubmission.createMany({
      data: [
        {
          id: submission.id,
          companyId: this.companyId,
          formId: submission.formId,
          outcome: submission.outcome,
          recordId: submission.recordId,
          personRecordId: submission.personRecordId,
          ipHash: submission.ipHash,
          locale: submission.locale,
          ...(submission.answers ? { answers: submission.answers } : {}),
          consentText: submission.consent?.text ?? null,
          consentVersion: submission.consent?.version ?? null,
          consentedAt: submission.consent?.at ?? null,
        },
      ],
      skipDuplicates: true,
    });
    if (count === 0) return false;
    await this.prisma.publicForm.update({
      where: { id: submission.formId, companyId: this.companyId },
      data: { submissionCount: { increment: 1 }, lastSubmittedAt: new Date() },
    });
    return true;
  }

  @BypassTenantGuard
  async deleteSubmissionsBeforeUnscoped(before: Date, limit: number): Promise<number> {
    const expired = await this.prisma.publicFormSubmission.findMany({
      where: { createdAt: { lt: before } },
      select: { id: true },
      take: limit,
    });
    const { count } = await this.prisma.publicFormSubmission.deleteMany({
      where: { id: { in: expired.map((submission) => submission.id) } },
    });
    return count;
  }

  @BypassTenantGuard
  async reassignCreatorUnscoped(args: { companyId: string; fromUserIds: string[]; toUserId: string }): Promise<number> {
    if (args.fromUserIds.length === 0) return 0;
    const { count } = await this.prisma.publicForm.updateMany({
      where: { companyId: args.companyId, createdById: { in: args.fromUserIds } },
      data: { createdById: args.toUserId },
    });
    return count;
  }

  async publicLinksAllowed(): Promise<boolean> {
    const company = await this.prisma.company.findUnique({
      where: { id: this.companyId },
      select: { allowPublicLinks: true },
    });
    return company?.allowPublicLinks === true;
  }

  @BypassTenantGuard
  findFormUnscoped(formId: string): Promise<PublicFormLookup | null> {
    return this.prisma.publicForm.findUnique({
      where: { id: formId },
      select: {
        ...FORM_SELECT,
        companyId: true,
        company: {
          select: {
            name: true,
            allowPublicLinks: true,
            deletingAt: true,
            brand: { select: { accentColor: true, logoKey: true } },
          },
        },
        type: { select: { archived: true } },
      },
    });
  }
}
