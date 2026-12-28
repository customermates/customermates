import type { Action } from "@/generated/prisma";
import type { RecordRelationship, RecordType } from "./record-model.schema";

export type ListGrant = { typeId: string; roleId: string; actions: readonly Action[] };
type ParentRelationship = Pick<RecordRelationship, "id" | "targetTypeId">;
type ListModel = {
  types: ReadonlyArray<Pick<RecordType, "id" | "parentRelationshipId">>;
  relationships: readonly ParentRelationship[];
};
type ListAccess = ReturnType<typeof listAccess>;
export type AccessState = { model: ListModel; grants: readonly ListGrant[] };

export const MAX_PARENT_DEPTH = 12;
const READS: readonly Action[] = ["readOwn", "readAll"];
const CHANGES: readonly Action[] = ["update", "delete"];
const ACTIONS: readonly Action[] = ["create", ...READS, ...CHANGES];

function actionOnParent(action: Action): Action {
  return action === "create" || action === "delete" ? "update" : action;
}

export function listAccess({ model, grants }: AccessState) {
  const types = new Map(model.types.map((type) => [type.id, type]));
  const relations = new Map(model.relationships.map((relation) => [relation.id, relation]));
  const granted = new Map(grants.map((grant) => [`${grant.roleId}:${grant.typeId}`, new Set(grant.actions)]));
  const hasParent = (typeId: string) => Boolean(types.get(typeId)?.parentRelationshipId);
  const parentOf = (typeId: string): ParentRelationship | undefined =>
    relations.get(types.get(typeId)?.parentRelationshipId ?? "");
  const grantedOnList = (roleId: string, typeId: string, action: Action): boolean =>
    granted.get(`${roleId}:${typeId}`)?.has(action) ?? false;
  const allows = (roleId: string, typeId: string, action: Action, depth = 0): boolean => {
    if (depth > MAX_PARENT_DEPTH) return false;
    if (!hasParent(typeId)) return grantedOnList(roleId, typeId, action);
    const parent = parentOf(typeId);
    return Boolean(parent && allows(roleId, parent.targetTypeId, actionOnParent(action), depth + 1));
  };
  const parentPath = (typeId: string): string => {
    const path: string[] = [];
    for (let parent = parentOf(typeId); parent && path.length <= MAX_PARENT_DEPTH; parent = parentOf(typeId)) {
      path.push(parent.id);
      typeId = parent.targetTypeId;
    }
    return path.join(":");
  };
  return { allows, grantedOnList, parentOf, parentPath };
}

function ownGrantsOnly({ model, grants }: AccessState): AccessState {
  return { model: { ...model, types: model.types.map((type) => ({ ...type, parentRelationshipId: null })) }, grants };
}

function holds(access: ListAccess, roleId: string, typeId: string, action: Action, parentPath: string): boolean {
  if (action !== "readOwn") return access.allows(roleId, typeId, action);
  return (
    access.allows(roleId, typeId, "readAll") ||
    (access.allows(roleId, typeId, "readOwn") && access.parentPath(typeId) === parentPath)
  );
}

export function widensAccessBeyondRole(before: AccessState, after: AccessState, callerRoleId: string): boolean {
  const effective = { before: listAccess(before), after: listAccess(after) };
  const stored = { before: listAccess(ownGrantsOnly(before)), after: listAccess(ownGrantsOnly(after)) };
  const remaining = new Set(after.model.types.map((type) => type.id));
  const typeIds = before.model.types.map((type) => type.id).filter((id) => remaining.has(id));
  const roleIds = [...new Set(after.grants.map((grant) => grant.roleId))];
  const callerHolds = (view: typeof effective, typeId: string, action: Action) =>
    [view.before, view.after].every((access) =>
      holds(access, callerRoleId, typeId, action, view.after.parentPath(typeId)),
    );
  const gainsAction = (view: typeof effective, roleId: string, typeId: string, action: Action) =>
    view.after.allows(roleId, typeId, action) &&
    !holds(view.before, roleId, typeId, action, view.after.parentPath(typeId));
  const gains = (view: typeof effective, roleId: string, typeId: string, action: Action) =>
    gainsAction(view, roleId, typeId, action) ||
    (CHANGES.includes(action) &&
      view.after.allows(roleId, typeId, action) &&
      READS.some((read) => gainsAction(view, roleId, typeId, read)));
  return typeIds.some((typeId) =>
    ACTIONS.some(
      (action) =>
        (roleIds.some((roleId) => gains(effective, roleId, typeId, action)) &&
          !callerHolds(effective, typeId, action)) ||
        (roleIds.some((roleId) => gains(stored, roleId, typeId, action)) &&
          !(callerHolds(stored, typeId, action) && callerHolds(effective, typeId, action))),
    ),
  );
}
