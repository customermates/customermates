"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import type { RecordRef } from "@/features/records/record-model.schema";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { SURFACE } from "@/core/data-view/data-view-keys";
import { Button } from "@/components/ui/button";
import { DataViewViewsRail } from "@/components/data-view/views/data-view-views-rail";
import { FilterPopover } from "@/components/data-view/header/filter-popover";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import { ActivitiesList, TimelineEmptyState, TimelineNotice } from "./activities-list";
import { ActivityTimelineSkeleton } from "./activity-timeline-skeleton";
import { RecordActivityViewsStore } from "./record-activity-views.store";
import { withWorkspaceHref } from "@/core/navigation/workspace-paths";
import { useWorkspaceSlug } from "@/i18n/navigation";

export function useRecordActivityViews(record: RecordRef | null, viewSyncToUrl: boolean, includeTrashed = false) {
  const locale = useLocale();
  const root = useRootStore();
  const params = useSearchParams();
  const workspaceSlug = useWorkspaceSlug();
  const viewPathname = withWorkspaceHref(
    record ? `/${locale}/records/${record.typeId}/${record.recordId}` : `/${locale}/settings/activity`,
    workspaceSlug,
  );
  const requestedView =
    viewSyncToUrl && params.get("viewSurface") === SURFACE.entityTimeline ? params.get("view") : null;
  const [store] = useState(
    () =>
      new RecordActivityViewsStore(
        root,
        record,
        viewPathname,
        viewSyncToUrl,
        requestedView ?? undefined,
        includeTrashed,
      ),
  );
  const appliedView = useRef(requestedView);
  useEffect(() => {
    store.mount();
    runUserAction(() => store.load());
    const release = root.recordWorkspaceStore.subscribe(() => store.load());
    return () => {
      release();
      store.dispose();
    };
  }, [root, store]);
  useEffect(() => {
    if (appliedView.current === requestedView) return;
    appliedView.current = requestedView;
    store.followRequestedView(requestedView);
  }, [store, requestedView]);
  return store;
}

export const ActivitiesFeed = observer(function ActivitiesFeed({
  empty,
  store,
}: {
  empty?: ReactNode;
  store: RecordActivityViewsStore;
}) {
  const t = useTranslations();
  const error = store.error || store.dataRequest.status === "refresh-error";
  return (
    <>
      {error && (
        <div className="space-y-2" role="status">
          <TimelineNotice label={t("EntityTimeline.error")} />

          <Button size="sm" type="button" variant="secondary" onClick={() => runUserAction(() => store.load())}>
            {t("ErrorCard.retry")}
          </Button>
        </div>
      )}

      {!store.isReady && !error ? (
        <ActivityTimelineSkeleton />
      ) : store.items.length || store.hasMore ? (
        <ActivitiesList
          hasMore={store.hasMore}
          items={store.items}
          loading={store.loading}
          onLoadOlder={() => runUserAction(() => store.load(true))}
        />
      ) : (
        !error &&
        (store.filters?.length ? (
          <DataViewEmpty reason="filtered" store={store} />
        ) : (
          (empty ?? <TimelineEmptyState label={t("Dashboard.activityWidget.noActivity")} />)
        ))
      )}
    </>
  );
});

export const RecordActivitiesPanel = observer(function RecordActivitiesPanel({
  record,
  viewSyncToUrl = false,
  trashed = false,
}: {
  record: RecordRef;
  viewSyncToUrl?: boolean;
  trashed?: boolean;
}) {
  const t = useTranslations();
  const store = useRecordActivityViews(record, viewSyncToUrl && !trashed, trashed);
  if (trashed) {
    return (
      <div className="space-y-3" data-record-activities-read-only="">
        <ActivitiesFeed store={store} />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <DataViewViewsRail
        actions={<FilterPopover compact store={store} />}
        countLabel={(count) => t("DataView.views.activityCount", { count })}
        store={store}
      />

      <ActivitiesFeed store={store} />
    </div>
  );
});
