import type { DataViewSkeletonSpec } from "@/components/data-view/data-view-skeleton";
import type { DataViewView } from "@/components/data-view/data-view-state";

import { DataViewSkeleton } from "@/components/data-view/data-view-skeleton";

type Props = { animated?: boolean; view?: DataViewView };

export function WebhookDeliveriesPageSkeleton({ animated = true, view = "table" }: Props) {
  const spec: DataViewSkeletonSpec =
    view === "table" ? { phoneRows: true, tableVariant: "plain", view } : { identity: "text", view };
  return <DataViewSkeleton data-webhook-deliveries-page-skeleton animated={animated} spec={spec} />;
}
