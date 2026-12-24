"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { useHeadedByPage } from "@/components/layout/use-headed-by-page";
import { useRootStore } from "@/core/stores/root-store.provider";
import { stripWorkspacePrefix } from "@/core/navigation/workspace-paths";

export function RecordUnavailableBreadcrumb({ kind }: { kind: "denied" | "missing" }) {
  const pathname = stripWorkspacePrefix(usePathname());
  const t = useTranslations();
  const { layoutStore } = useRootStore();
  const [, records, typeId, recordId, extra] = pathname.split("/").filter(Boolean);
  const title = kind === "denied" ? t("AccessDeniedPage.title") : t("NotFoundPage.title");
  useHeadedByPage();

  useEffect(() => {
    if (records !== "records" || !typeId || extra) return;
    const key = `records:${typeId}`;
    layoutStore.setRuntimeIdentity({
      scope: "entity",
      key,
      title: recordId ? t("RecordModel.records") : title,
      pictureUrl: null,
      avatarKind: null,
      ...(recordId ? { record: { id: recordId, title, pictureUrl: null, showAvatar: false } } : {}),
    });
    return () => layoutStore.clearRuntimeIdentity("entity", key);
  }, [records, typeId, recordId, extra, layoutStore, t, title]);

  return null;
}
