"use client";

import { History } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import { DataViewLayout } from "@/components/data-view/data-view-layout";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { ActivityTimelineSkeleton } from "@/features/messaging/activities/activity-timeline-skeleton";
import { ActivitiesFeed, useRecordActivityViews } from "@/features/messaging/activities/record-activities-panel";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

const ActivityPageViewContent = observer(function ActivityPageView() {
  const t = useTranslations();
  const store = useRecordActivityViews(null, false);
  const toolbar = useMemo(() => <DataViewToolbar showDisplayOptions={false} store={store} />, [store]);
  useSetTopBarActions(toolbar);

  return (
    <DataViewLayout showPagination={false} store={store}>
      <div className="flex flex-col p-4" data-slot="feed-container">
        <ActivitiesFeed
          empty={
            <DataViewEmpty
              background={<ActivityTimelineSkeleton animated={false} rows={18} />}
              descriptor={{ title: t("AuditLog.emptyTitle"), body: t("AuditLog.emptyBody"), icon: History }}
              reason="true-empty"
              store={store}
            />
          }
          store={store}
        />
      </div>
    </DataViewLayout>
  );
});

export const ActivityPageView = serverRenderedClient(ActivityPageViewContent);
