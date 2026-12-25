"use client";

import type { ColumnDef } from "@tanstack/react-table";
import type { MemberDto } from "@/features/user/user.schema";

import { useMemo } from "react";
import { useTranslations } from "next-intl";

import { AppChip } from "@/components/chip/app-chip";
import { EmptyValue } from "@/components/shared/empty-value";
import { Avatar } from "@/components/ui/avatar";
import { USER_STATUS_COLORS_MAP } from "@/constants/user-statuses";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { memberName } from "@/core/utils/member-name";
import { roleDisplayName } from "@/features/role/role-display-name";

export function useMemberColumns(): ColumnDef<MemberDto>[] {
  const { rolesStore } = useRootStore();
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  const roles = rolesStore.items;

  return useMemo<ColumnDef<MemberDto>[]>(
    () => [
      {
        accessorKey: "firstName",
        id: "name",
        header: t("Common.table.columns.name"),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex min-w-0 items-center gap-2">
              <Avatar name={[item.firstName, item.lastName]} src={item.avatarUrl} />

              <div className="max-w-full overflow-hidden">
                <div className="truncate text-sm">{memberName(item)}</div>

                <div className="truncate text-xs font-normal text-muted-foreground">{item.email}</div>
              </div>
            </div>
          );
        },
      },
      {
        id: "email",
        header: t("Common.table.columns.email"),
        cell: ({ row }) => <span className="text-sm">{row.original.email}</span>,
      },
      {
        id: "role",
        header: t("Common.table.columns.role"),
        cell: ({ row }) => {
          const role = roles.find((item) => item.id === row.original.roleId);
          return role ? <AppChip>{roleDisplayName(role, t("RoleModal.systemName"))}</AppChip> : <EmptyValue />;
        },
      },
      {
        id: "status",
        header: t("Common.table.columns.status"),
        cell: ({ row }) =>
          row.original.leftAt ? (
            <AppChip variant="secondary">{t("WorkspaceMembership.left")}</AppChip>
          ) : row.original.pausedByPlanAt ? (
            <AppChip data-plan-paused="" variant="secondary">
              {t("PlanPause.memberStatus")}
            </AppChip>
          ) : (
            <AppChip variant={USER_STATUS_COLORS_MAP[row.original.status]}>
              {t(`Common.userStatuses.${row.original.status}`)}
            </AppChip>
          ),
      },
      {
        accessorKey: "updatedAt",
        id: "updatedAt",
        header: t("Common.table.columns.updatedAt"),
        cell: ({ row }) => (
          <span className="text-sm">{intlStore.formatNumericalShortDateTime(row.original.updatedAt)}</span>
        ),
      },
      {
        accessorKey: "createdAt",
        id: "createdAt",
        header: t("Common.table.columns.createdAt"),
        cell: ({ row }) => (
          <span className="text-sm">{intlStore.formatNumericalShortDateTime(row.original.createdAt)}</span>
        ),
      },
    ],
    [intlStore, roles, t],
  );
}
