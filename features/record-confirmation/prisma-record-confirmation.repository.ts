import type { RecordConfirmationRepo } from "./record-confirmation.repo";
import type { AddRecordConfirmationRuleData, RecordConfirmationRule } from "./record-confirmation.schema";

import { TenantRepository } from "@/core/base/tenant-repository";

const RULE_SELECT = { id: true, typeId: true, fieldId: true, optionId: true } as const;

export class PrismaRecordConfirmationRepo extends TenantRepository implements RecordConfirmationRepo {
  constructor(private readonly scopedCompanyId?: string) {
    super();
  }

  override get companyId(): string {
    return this.scopedCompanyId ?? super.companyId;
  }

  findConfirmationRules(): Promise<RecordConfirmationRule[]> {
    return this.prisma.recordConfirmationRule.findMany({
      where: { companyId: this.companyId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: RULE_SELECT,
    });
  }

  async addConfirmationRule(rule: AddRecordConfirmationRuleData): Promise<RecordConfirmationRule | null> {
    const [added] = await this.prisma.recordConfirmationRule.createManyAndReturn({
      data: [{ ...rule, companyId: this.companyId }],
      skipDuplicates: true,
      select: RULE_SELECT,
    });
    return added ?? null;
  }

  async removeConfirmationRule(id: string): Promise<RecordConfirmationRule | null> {
    const rule = await this.prisma.recordConfirmationRule.findFirst({
      where: { companyId: this.companyId, id },
      select: RULE_SELECT,
    });
    if (!rule) return null;
    const { count } = await this.prisma.recordConfirmationRule.deleteMany({
      where: { companyId: this.companyId, id },
    });
    return count ? rule : null;
  }
}
