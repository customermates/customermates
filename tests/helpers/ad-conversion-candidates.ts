import { PrismaAdConversionExportRepo } from "@/ee/operator/prisma-ad-conversion-export.repository";

export const createTestAdConversionCandidates = (companyIds: readonly string[]) => {
  const exports = new PrismaAdConversionExportRepo();
  return {
    listAdConversionCandidatesUnscoped: async (version: string) =>
      (await exports.listAdConversionCandidatesUnscoped(version)).filter((row) => companyIds.includes(row.companyId)),
  };
};
