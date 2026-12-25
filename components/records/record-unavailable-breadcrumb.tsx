"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { useHeadedByPage } from "@/components/layout/use-headed-by-page";
import { useRootStore } from "@/core/stores/root-store.provider";
import { stripWorkspacePrefix } from "@/core/navigation/workspace-paths";

import { useRecordRouteReady } from "./use-record-route-ready";

export function RecordUnavailableBreadcrumb({ kind }: { kind: "denied" | "missing" }) {
  const pathname = stripWorkspacePrefix(usePathname());
  const t = useTranslations();
  const { layoutStore } = useRootStore();
  const [, area, typeId, recordId] = pathname.split("/").filter(Boolean);
  const title = kind === "denied" ? t("AccessDeniedPage.title") : t("NotFoundPage.title");
  useHeadedByPage();
  useRecordRouteReady();

  useEffect(() => {
    if (area !== "records" || !typeId) {
      layoutStore.setRuntimeIdentity({ scope: "missing", key: pathname, title, pictureUrl: null, avatarKind: null });
      return () => layoutStore.clearRuntimeIdentity("missing", pathname);
    }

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
  }, [pathname, area, typeId, recordId, layoutStore, t, title]);

  return null;
}
