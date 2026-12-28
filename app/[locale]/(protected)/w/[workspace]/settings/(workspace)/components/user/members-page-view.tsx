"use client";

import type { ReactNode } from "react";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { RoleDto } from "@/features/role/get-roles.interactor";
import type { MemberDto } from "@/features/user/user.schema";

import { observer } from "mobx-react-lite";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeftRight, UserMinus } from "lucide-react";

import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DataViewContent } from "@/components/data-view/data-view-content";
import { RowActions } from "@/components/data-view/row-actions";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import { DataViewLayout } from "@/components/data-view/data-view-layout";
import { resolveDataViewPageState, resolveDataViewView } from "@/components/data-view/data-view-state";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { useDataViewSync } from "@/components/data-view/use-data-view-sync";
import { PageState } from "@/components/page-state/page-state";
import { Button } from "@/components/ui/button";
import { useRootStore } from "@/core/stores/root-store.provider";
import { Status } from "@/generated/prisma";
import { runUserAction } from "@/core/errors/report-application-error";

import { MembersPageSkeleton } from "./members-page-skeleton";
import { SeatSwapDialog } from "./seat-swap-dialog";
import { useMemberRemovalConfirmation } from "./user-modal";
import { useMemberColumns } from "./use-member-columns";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { memberNameOrEmail } from "@/core/utils/member-name";

type Props = {
  initialRoles: GetResult<RoleDto>;
  initialUsers: GetResult<MemberDto>;
};

const phoneRow = { details: ["email", "role"], status: "status" };

const MembersPageViewContent = observer(function MembersPageView({ initialRoles, initialUsers }: Props) {
  const { companyInviteModalStore, rolesStore, subscriptionStore, userModalStore, usersStore, userStore } =
    useRootStore();
  const confirmRemoval = useMemberRemovalConfirmation();
  const [swapTarget, setSwapTarget] = useState<MemberDto | null>(null);
  const canSwapSeat = Boolean(subscriptionStore.subscription?.onFreePlan && userStore.user?.role?.isSystemRole);

  useDataViewSync(usersStore, initialUsers);
  const columns = useMemberColumns();
  const t = useTranslations();

  useLayoutEffect(() => rolesStore.setItems(initialRoles), [initialRoles, rolesStore]);

  const view = resolveDataViewView(usersStore.viewMode, usersStore.canBoard);
  const pageState = resolveDataViewPageState({
    explicitlyUnpaginated: false,
    hasActiveQuery: Boolean(usersStore.searchTerm?.trim()) || (usersStore.filters?.length ?? 0) > 0,
    isGrouped: usersStore.isGrouped,
    itemCount: usersStore.items.length,
    request: usersStore.dataRequest,
    total: usersStore.pagination?.total,
  });
  const handleAdd = useCallback(() => {
    runUserAction(() => companyInviteModalStore.generateInviteLink());
    companyInviteModalStore.open();
  }, [companyInviteModalStore]);
  const allowedAdd = usersStore.canManage ? handleAdd : undefined;
  const addLabel = t("WorkspaceMenu.inviteMembers");
  const topBarNode = useMemo(
    () => (
      <DataViewToolbar
        addLabel={addLabel}
        anchorScope="settings-members"
        phoneRow={phoneRow}
        searchLabel={t("Common.filters.searchFields.members")}
        store={usersStore}
        onAdd={allowedAdd}
      />
    ),
    [addLabel, allowedAdd, t, usersStore],
  );
  useSetTopBarActions(topBarNode);

  let body: ReactNode;
  switch (pageState) {
    case "error":
      body = (
        <PageState
          action={
            <Button size="sm" variant="secondary" onClick={() => usersStore.setQueryOptions({ forceRefresh: true })}>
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
        <PageState background={<MembersPageSkeleton view={view} />} label={t("PageState.loading")} state="loading" />
      );
      break;
    case "filtered-empty":
      body = <DataViewEmpty reason="filtered" store={usersStore} />;
      break;
    case "true-empty":
      body = (
        <DataViewEmpty
          addLabel={addLabel}
          background={<MembersPageSkeleton animated={false} view={view} />}
          reason="true-empty"
          store={usersStore}
          onAdd={allowedAdd}
        />
      );
      break;
    case "content":
      body = (
        <DataViewContent
          columns={columns}
          phoneRow={phoneRow}
          rowActions={(user) => (
            <RowActions
              contextAction={
                canSwapSeat && user.pausedByPlanAt && !user.leftAt
                  ? { label: t("PlanPause.swapAction"), icon: ArrowLeftRight, onSelect: () => setSwapTarget(user) }
                  : undefined
              }
              deleteIcon={UserMinus}
              deleteLabel={t("MemberRemoval.action")}
              name={memberNameOrEmail(user)}
              onDelete={
                userModalStore.offersRemovalFor(user)
                  ? async () => {
                      await userModalStore.loadById(user.id);
                      if (userModalStore.loadedUserId === user.id && userModalStore.showsRemoval) {
                        confirmRemoval(
                          {
                            name: memberNameOrEmail(user),
                            pending: userModalStore.loadedStatus === Status.pendingAuthorization,
                          },
                          user.id,
                        );
                      }
                    }
                  : undefined
              }
              onOpen={() => runUserAction(() => userModalStore.loadById(user.id))}
            />
          )}
          rowLabel={memberNameOrEmail}
          store={usersStore}
          view={view}
          onRowClick={(user) => runUserAction(() => userModalStore.loadById(user.id))}
        />
      );
      break;
    default: {
      const exhaustive: never = pageState;
      body = exhaustive;
    }
  }

  return (
    <DataViewLayout
      showPagination={pageState === "content" && view !== "board" && !usersStore.isGrouped}
      store={usersStore}
    >
      {body}

      <SeatSwapDialog
        isAdmin={Boolean(swapTarget && rolesStore.items.find((role) => role.id === swapTarget.roleId)?.isSystemRole)}
        target={swapTarget}
        onClose={() => setSwapTarget(null)}
      />
    </DataViewLayout>
  );
});

export const MembersPageView = serverRenderedClient(MembersPageViewContent);
