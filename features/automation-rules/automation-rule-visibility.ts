import type { PermissionRole } from "@/core/base/permission.service";

import { Resource } from "@/generated/prisma";
import { roleReadScope } from "@/core/base/permission.service";

export function canSeeRule(
  user: { id: string; role: PermissionRole | null | undefined },
  rule: { ownerUserId: string | null },
): boolean {
  return roleReadScope(user.role, Resource.routines) === "all" || rule.ownerUserId === user.id;
}
