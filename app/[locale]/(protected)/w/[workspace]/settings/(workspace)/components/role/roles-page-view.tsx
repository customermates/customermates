"use client";

import type { ReactNode } from "react";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { RoleDto } from "@/features/role/get-roles.interactor";

import { observer } from "mobx-react-lite";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DataViewContent } from "@/components/data-view/data-view-content";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import { DataViewLayout } from "@/components/data-view/data-view-layout";
import { resolveDataViewPageState, resolveDataViewView } from "@/components/data-view/data-view-state";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { PageState } from "@/components/page-state/page-state";
import { Button } from "@/components/ui/button";
import { useRootStore } from "@/core/stores/root-store.provider";
import { runUserAction } from "@/core/errors/report-application-error";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { useModalRegistration } from "@/components/modal/use-modal-registration";
import { RowActions } from "@/components/data-view/row-actions";
import { roleDisplayName } from "@/features/role/role-display-name";
import { Action } from "@/generated/prisma";

import { RoleModal } from "./role-modal";
import { RoleModalStore } from "./role-modal.store";
import { RolesPageSkeleton } from "./roles-page-skeleton";
import { useRoleColumns } from "./use-role-columns";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

type Props = { initialRoles: GetResult<RoleDto> };

const phoneRow = { details: ["description"], status: "type" };

const RolesPageViewContent = observer(function RolesPageView({ initialRoles }: Props) {
  const root = useRootStore();
  const { rolesStore } = root;
  const [roleModalStore] = useState(() => new RoleModalStore(root));

  useModalRegistration(roleModalStore);
  const columns = useRoleColumns();
  const t = useTranslations();
  useLayoutEffect(() => rolesStore.setItems(initialRoles), [initialRoles, rolesStore]);
  const { showDeleteConfirmation } = useDeleteConfirmation();
  const canDeleteRoles = roleModalStore.allows(Action.delete);
  const rowActions = useCallback(
    (role: RoleDto) => (
      <RowActions
        name={role.name}
        onDelete={
          canDeleteRoles && !role.isSystemRole && !role.hasUsersAssigned
            ? async () => {
                if (await roleModalStore.openForDelete(role))
                  showDeleteConfirmation(() => roleModalStore.delete(role.id), role.name);
              }
            : undefined
        }
        onOpen={() => roleModalStore.editRole(role)}
      />
    ),
    [canDeleteRoles, roleModalStore, showDeleteConfirmation],
  );

  const view = resolveDataViewView(rolesStore.viewMode, rolesStore.canBoard);
  const pageState = resolveDataViewPageState({
    explicitlyUnpaginated: false,
    hasActiveQuery: (rolesStore.filters?.length ?? 0) > 0,
    isGrouped: rolesStore.isGrouped,
    itemCount: rolesStore.items.length,
    request: rolesStore.dataRequest,
    total: rolesStore.pagination?.total,
  });
  const addLabel = t("RoleModal.newTitle");
  const topBarNode = useMemo(
    () => (
      <DataViewToolbar
        addLabel={addLabel}
        anchorScope="settings-roles"
        phoneRow={phoneRow}
        store={rolesStore}
        onAdd={roleModalStore.add}
      />
    ),
    [addLabel, roleModalStore.add, rolesStore],
  );
  useSetTopBarActions(topBarNode);

  let body: ReactNode;
  switch (pageState) {
    case "error":
      body = (
        <PageState
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => runUserAction(() => rolesStore.refreshQuery().catch(() => undefined))}
            >
              {t("ErrorCard.retry")}
            </Button>
          }
          description={t("ErrorCard.contactSupport")}
          state="error"
          title={t("ErrorCard.title")}
        />
      );
      break;
    case "loading":
      body = (
        <PageState background={<RolesPageSkeleton view={view} />} label={t("PageState.loading")} state="loading" />
      );
      break;
    case "filtered-empty":
      body = <DataViewEmpty reason="filtered" store={rolesStore} />;
      break;
    case "true-empty":
      body = (
        <DataViewEmpty
          addLabel={addLabel}
          background={<RolesPageSkeleton animated={false} view={view} />}
          reason="true-empty"
          store={rolesStore}
          onAdd={roleModalStore.add}
        />
      );
      break;
    case "content":
      body = (
        <DataViewContent
          columns={columns}
          phoneRow={phoneRow}
          rowActions={rowActions}
          rowLabel={(role) => roleDisplayName(role, t("RoleModal.systemName"))}
          store={rolesStore}
          view={view}
          onRowClick={roleModalStore.editRole}
        />
      );
      break;
    default: {
      const exhaustive: never = pageState;
      body = exhaustive;
    }
  }

  return (
    <>
      <DataViewLayout
        showPagination={pageState === "content" && view !== "board" && !rolesStore.isGrouped}
        store={rolesStore}
      >
        {body}
      </DataViewLayout>

      <RoleModal store={roleModalStore} />
    </>
  );
});

export const RolesPageView = serverRenderedClient(RolesPageViewContent);
