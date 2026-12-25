import { getTranslations } from "next-intl/server";

import { UnavailableCard } from "@/components/shared/unavailable-card";

export default async function PublicLinkNotFound() {
  const t = await getTranslations();

  return (
    <UnavailableCard
      body={t("PublicLink.unavailableBody")}
      homeLabel={t("PublicLink.toHome")}
      subtitle={t("PublicLink.unavailableSubtitle")}
      title={t("PublicLink.unavailableTitle")}
    />
  );
}
