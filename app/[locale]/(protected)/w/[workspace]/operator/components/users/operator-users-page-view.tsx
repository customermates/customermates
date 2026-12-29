"use client";

import type { GetResult } from "@/core/base/base-get.interactor";
import type { OperatorUserRowDto } from "@/ee/operator/operator-lists.schema";

import { useTranslations } from "next-intl";

import { useRootStore } from "@/core/stores/root-store.provider";

import { OperatorListPage } from "../operator-list-page";
import { OperatorUserModal } from "./operator-user-modal";
import { OperatorUsersPageSkeleton } from "./operator-users-page-skeleton";
import { useOperatorUserColumns } from "./use-operator-user-columns";

type Props = { initialUsers: GetResult<OperatorUserRowDto> };

export function OperatorUsersPageView({ initialUsers }: Props) {
  const { operatorUsersStore } = useRootStore();
  const columns = useOperatorUserColumns();
  const t = useTranslations();

  return (
    <OperatorListPage
      anchorScope="operator-users"
      columns={columns}
      descriptor={{ title: t("OperatorUsers.emptyTitle"), body: t("OperatorUsers.emptyBody") }}
      initialRows={initialUsers}
      renderModal={(user, onClose) => <OperatorUserModal user={user} onClose={onClose} />}
      searchLabel={t("Common.filters.searchFields.operatorUsers")}
      skeleton={OperatorUsersPageSkeleton}
      store={operatorUsersStore}
    />
  );
}
