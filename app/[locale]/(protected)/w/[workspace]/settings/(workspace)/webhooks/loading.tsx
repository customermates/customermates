import { getTranslations } from "next-intl/server";

import { PageState } from "@/components/page-state/page-state";
import { PageContainer } from "@/components/shared/page-container";
import { WebhooksPageSkeleton } from "../components/webhook/webhooks-page-skeleton";

export default async function Loading() {
  const t = await getTranslations("PageState");
  return (
    <PageContainer padded={false}>
      <PageState
        background={<WebhooksPageSkeleton />}
        className="h-(--app-body-block)"
        label={t("loading")}
        state="loading"
      />
    </PageContainer>
  );
}
