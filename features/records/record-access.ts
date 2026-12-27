import type { Action, RecordTypeGrant } from "@/generated/prisma";
import type { RecordActor, RecordRepo, StoredRecord } from "./record.repo";
import type { RecordActorRepo } from "./record-actor.repo";
import type { DeletedRecordList } from "./deleted-record-source.repo";
import type { RecordAccessMap, RecordReadScope, SavedValueAccess } from "./record-query.schema";

import type { RecordModel } from "./record-model.schema";
import type { ReadScope } from "@/core/base/permission.service";

import { roleCanRead, rolePermits, roleReadScope } from "@/core/base/permission.service";
import { UserAccessor } from "@/core/base/user-accessor";
import { readOnceInTransaction } from "@/core/decorators/read-once-in-transaction";
import { listAccess } from "./list-access";

export class RecordAccessPolicy extends UserAccessor {
  constructor(
    private actors: RecordActorRepo,
    private records: RecordRepo,
  ) {
    super();
  }

  load() {
    return readOnceInTransaction(`record-access:${this.companyId}:${this.userId}`, () => this.loadUncached());
  }

  private async loadUncached() {
    const [actor, grants, model, deletedLists] = await Promise.all([
      this.actors.getCurrentRecordActorCompanyWide(),
      this.records.getGrants(),
      this.records.getModel(),
      this.records.getDeletedLists(),
    ]);
    return recordAccessForActor({
      actor,
      grants,
      model,
      deletedLists,
      records: this.records,
      companyId: this.companyId,
      userId: this.userId,
    });
  }

  canAssign(actor: RecordActor | null, ids: string[], canAssignOthers: boolean): boolean {
    return actor !== null && (canAssignOthers || ids.every((id) => id === actor.id));
  }

  async activeMembers(ids: string[]): Promise<boolean> {
    const unique = new Set(ids);
    if (!unique.size) return true;
    return (await this.actors.findRecordAssigneesCompanyWide([...unique])).length === unique.size;
  }
}

export type RecordAccess = ReturnType<typeof recordAccessForActor>;

export function recordAccessForActor({
  actor,
  grants,
  model,
  deletedLists,
  records,
  companyId,
  userId,
}: {
  actor: RecordActor | null;
  grants: RecordTypeGrant[];
  model: RecordModel;
  deletedLists: DeletedRecordList[];
  records: Pick<RecordRepo, "linkedRecordsCompanyWide" | "getRecordCompanyWide" | "getTrashedParentCompanyWide">;
  companyId: string;
  userId: string;
}) {
  const valid = actor?.id === userId && actor.status === "active" && actor.role?.companyId === companyId;
  const role = valid ? actor.role : null;
  const isAdmin = role?.isSystemRole === true;
  const activeTypeIds = new Set(model.types.filter((type) => !type.archived).map((type) => type.id));
  const lists = listAccess({ model, grants: grants.filter((grant) => grant.companyId === companyId) });
  const { parentOf } = lists;
  const allowed = (typeId: string, action: Action): boolean =>
    isAdmin || (role ? lists.allows(role.id, typeId, action) : false);
  const grantedOnList = (typeId: string, action: Action): boolean =>
    isAdmin || (role ? lists.grantedOnList(role.id, typeId, action) : false);
  const readScope = (typeId: string): ReadScope =>
    allowed(typeId, "readAll") ? "all" : allowed(typeId, "readOwn") ? "own" : "none";
  const canReadType = (typeId: string) => readScope(typeId) !== "none";
  const scopeFor = (typeId: string, includeTrash = false, depth = 0): RecordReadScope => {
    if (depth > 12 || (!includeTrash && !activeTypeIds.has(typeId))) return { userId: userId, access: "none" };
    const access = readScope(typeId);
    const parent = !isAdmin && parentOf(typeId);
    return {
      userId: userId,
      access,
      ...(parent
        ? {
            parent: {
              relationId: parent.id,
              typeId: parent.targetTypeId,
              scope: scopeFor(parent.targetTypeId, includeTrash, depth + 1),
            },
          }
        : {}),
    };
  };
  const deletedListAccess = (list: DeletedRecordList, roleId: string | undefined): ReadScope => {
    const readBy = (roleIds: string[]) => roleId !== undefined && roleIds.includes(roleId);
    return readBy(list.readAllRoleIds) ? "all" : readBy(list.readOwnRoleIds) ? "own" : "none";
  };
  const deletedTypeIds = new Set(deletedLists.map((list) => list.typeId));
  const savedValues: SavedValueAccess = {
    everything: isAdmin,
    lists: new Map(
      model.types
        .filter((type) => !deletedTypeIds.has(type.id))
        .map((type) => [type.id, scopeFor(type.id, true)] as const),
    ),
    deletedLists: new Map(
      deletedLists.map((list) => [list.typeId, { userId, access: deletedListAccess(list, role?.id) }] as const),
    ),
  };
  const coversDeletedLists = (roleId: string): boolean =>
    isAdmin ||
    deletedLists.every((list) => {
      const theirs = deletedListAccess(list, roleId);
      const held = deletedListAccess(list, role?.id);
      return theirs === "none" || held === "all" || held === theirs;
    });
  const canRead = async (record: StoredRecord, depth = 0): Promise<boolean> => {
    if (depth > 12 || !valid || record.companyId !== companyId || !activeTypeIds.has(record.typeId)) return false;
    if (isAdmin) return true;
    const parent = parentOf(record.typeId);
    if (parent) {
      const ref = { typeId: record.typeId, recordId: record.id };
      const parentRef = record.deletedAt
        ? await records.getTrashedParentCompanyWide(ref, parent.id)
        : (await records.linkedRecordsCompanyWide(ref, parent.id, "outgoing", 1))[0];
      const row = parentRef
        ? await records.getRecordCompanyWide(parentRef, { includeTrash: Boolean(record.deletedAt) })
        : null;
      return row !== null && canRead(row, depth + 1);
    }
    const scope = readScope(record.typeId);
    return (
      scope === "all" || (scope === "own" && record.assignments.some((assignment) => assignment.userId === userId))
    );
  };
  const resourceAllowed = (resource: string, action: Action) => rolePermits(role, resource, action);
  return {
    actor: valid ? actor : null,
    isAdmin,
    allowed,
    grantedOnList,
    coversDeletedLists,
    savedValues,
    allowedSystem: resourceAllowed,
    canReadSystem: (resource: string) => roleCanRead(role, resource),
    canManageSchema: resourceAllowed("dataModel", "update"),
    canAssignOthers: resourceAllowed("users", "readAll"),
    memberScope: { userId: userId, access: roleReadScope(role, "users") } as RecordReadScope,
    canManageRoles: rolePermits(role, "users", "update"),
    access: (typeIds: string[]): RecordAccessMap =>
      Object.assign(new Map(typeIds.map((typeId) => [typeId, scopeFor(typeId)] as const)), { savedValues }),
    readScope,
    canReadType,
    canRead,
  };
}
