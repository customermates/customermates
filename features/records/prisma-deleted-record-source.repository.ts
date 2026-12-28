import type { DeletedRecordList, DeletedRecordSelection, DeletedRecordSourceRepo } from "./deleted-record-source.repo";

import { Prisma } from "@/generated/prisma";
import { TenantRepository } from "@/core/base/tenant-repository";
import { listAccess, MAX_PARENT_DEPTH } from "./list-access";

function selected(selection: DeletedRecordSelection, record: Prisma.Sql): Prisma.Sql {
  if ("typeIds" in selection) return Prisma.sql`(${record}."typeId" = ANY(${selection.typeIds}::text[]))`;
  if ("trashItemIds" in selection)
    return Prisma.sql`(${record}."deletedAt" IS NOT NULL AND ${record}."trashItemId" = ANY(${selection.trashItemIds}::text[]))`;
  return Prisma.sql`(${record}."typeId" = ${selection.ref.typeId} AND ${record}.id = ${selection.ref.recordId})`;
}

export class PrismaDeletedRecordSourceRepo extends TenantRepository implements DeletedRecordSourceRepo {
  getDeletedListsCompanyWide(companyId: string): Promise<DeletedRecordList[]> {
    return this.prisma.deletedRecordList.findMany({
      where: { companyId },
      select: { typeId: true, readAllRoleIds: true, readOwnRoleIds: true },
    });
  }

  async keepListReadersCompanyWide(companyId: string, typeIds: string[]): Promise<void> {
    if (!typeIds.length) return;
    const [types, relationships, grants] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string; parentRelationshipId: string | null }>>(Prisma.sql`
        SELECT list.id, list.definition->>'parentRelationshipId' AS "parentRelationshipId"
        FROM "RecordTypeDefinition" list WHERE list."companyId" = ${companyId}`),
      this.prisma.recordRelationshipDefinition.findMany({
        where: { companyId },
        select: { id: true, targetTypeId: true },
      }),
      this.prisma.recordTypeGrant.findMany({ where: { companyId } }),
    ]);
    const access = listAccess({ model: { types, relationships }, grants });
    const roleIds = [...new Set(grants.map((grant) => grant.roleId))];
    await this.prisma.deletedRecordList.createMany({
      data: typeIds.map((typeId) => {
        const readAllRoleIds = roleIds.filter((roleId) => access.allows(roleId, typeId, "readAll"));
        const readOwnRoleIds = roleIds.filter(
          (roleId) => !readAllRoleIds.includes(roleId) && access.allows(roleId, typeId, "readOwn"),
        );
        return { companyId, typeId, readAllRoleIds, readOwnRoleIds };
      }),
      skipDuplicates: true,
    });
  }

  async keepRecordReadersCompanyWide(companyId: string, selection: DeletedRecordSelection): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "DeletedRecordReader" ("companyId", "typeId", "recordId", "userId")
      WITH RECURSIVE ancestry AS (
        SELECT record."typeId", record.id AS "recordId", record."typeId" AS "ancestorTypeId", record.id AS "ancestorId",
          record."deletedAt" IS NULL AS live, 0 AS depth
        FROM "CrmRecord" record
        WHERE record."companyId" = ${companyId} AND ${selected(selection, Prisma.raw("record"))}
          AND EXISTS (SELECT 1 FROM "RecordValueDependency" dependency
            JOIN "CrmRecord" owner ON owner."companyId" = ${companyId} AND owner."typeId" = dependency."typeId" AND owner.id = dependency."recordId"
            WHERE dependency."companyId" = ${companyId} AND dependency."sourceTypeId" = record."typeId" AND dependency."sourceId" = record.id
              AND ${selected(selection, Prisma.raw("owner"))} IS NOT TRUE)
        UNION ALL
        SELECT ancestry."typeId", ancestry."recordId", parent."typeId", parent.id, parent."deletedAt" IS NULL, ancestry.depth + 1
        FROM ancestry
        JOIN "RecordTypeDefinition" list ON list."companyId" = ${companyId} AND list.id = ancestry."ancestorTypeId"
        JOIN "RecordLink" link ON link."companyId" = ${companyId} AND link."relationId" = list.definition->>'parentRelationshipId'
          AND link."sourceTypeId" = ancestry."ancestorTypeId" AND link."sourceId" = ancestry."ancestorId"
          AND (link."deletedAt" IS NULL) = ancestry.live
        JOIN "CrmRecord" parent ON parent."companyId" = ${companyId} AND parent."typeId" = link."targetTypeId" AND parent.id = link."targetId"
        WHERE ancestry.depth < ${MAX_PARENT_DEPTH}
      )
      SELECT ${companyId}, ancestry."typeId", ancestry."recordId", assignment."userId"
      FROM ancestry
      JOIN "RecordTypeDefinition" list ON list."companyId" = ${companyId} AND list.id = ancestry."ancestorTypeId"
        AND list.definition->>'parentRelationshipId' IS NULL
      JOIN "RecordAssignment" assignment ON assignment."companyId" = ${companyId}
        AND assignment."typeId" = ancestry."ancestorTypeId" AND assignment."recordId" = ancestry."ancestorId"
      ON CONFLICT DO NOTHING`);
  }
}
