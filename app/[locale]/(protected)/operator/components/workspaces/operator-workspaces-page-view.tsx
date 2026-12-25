"use client";

import type { GetResult } from "@/core/base/base-get.interactor";
import type { OperatorWorkspaceRowDto } from "@/ee/operator/operator-lists.schema";

import { useTranslations } from "next-intl";

import { useRootStore } from "@/core/stores/root-store.provider";

import { OperatorListPage } from "../operator-list-page";
import { OperatorWorkspaceModal } from "./operator-workspace-modal";
import { OperatorWorkspacesPageSkeleton } from "./operator-workspaces-page-skeleton";
import { useOperatorWorkspaceColumns } from "./use-operator-workspace-columns";

type Props = { initialWorkspaces: GetResult<OperatorWorkspaceRowDto> };

export function OperatorWorkspacesPageView({ initialWorkspaces }: Props) {
  const { operatorWorkspacesStore } = useRootStore();
  const columns = useOperatorWorkspaceColumns();
  const t = useTranslations();

  return (
    <OperatorListPage
      anchorScope="operator-workspaces"
      columns={columns}
      descriptor={{ title: t("OperatorWorkspaces.emptyTitle"), body: t("OperatorWorkspaces.emptyBody") }}
      initialRows={initialWorkspaces}
      renderModal={(workspace, onClose) => <OperatorWorkspaceModal workspace={workspace} onClose={onClose} />}
      searchLabel={t("Common.filters.searchFields.operatorWorkspaces")}
      skeleton={OperatorWorkspacesPageSkeleton}
      store={operatorWorkspacesStore}
    />
  );
}
