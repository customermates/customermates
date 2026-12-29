"use client";

import type { GetResult } from "@/core/base/base-get.interactor";
import type { OperatorAuditRowDto } from "@/ee/operator/operator-lists.schema";

import { useTranslations } from "next-intl";

import { useRootStore } from "@/core/stores/root-store.provider";

import { OperatorListPage } from "../operator-list-page";
import { OperatorAuditPageSkeleton } from "./operator-audit-page-skeleton";
import { useOperatorAuditColumns } from "./use-operator-audit-columns";

type Props = { initialAudit: GetResult<OperatorAuditRowDto> };

export function OperatorAuditPageView({ initialAudit }: Props) {
  const { operatorAuditStore } = useRootStore();
  const columns = useOperatorAuditColumns();
  const t = useTranslations();

  return (
    <OperatorListPage
      anchorScope="operator-audit"
      columns={columns}
      descriptor={{ title: t("OperatorAudit.emptyTitle"), body: t("OperatorAudit.emptyBody") }}
      initialRows={initialAudit}
      searchLabel={t("Common.filters.searchFields.operatorAudit")}
      skeleton={OperatorAuditPageSkeleton}
      store={operatorAuditStore}
    />
  );
}
