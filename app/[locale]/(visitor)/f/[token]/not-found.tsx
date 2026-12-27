import { getTranslations } from "next-intl/server";

import { UnavailableCard } from "@/components/shared/unavailable-card";

export default async function PublicFormNotFound() {
  const t = await getTranslations();

  return (
    <UnavailableCard
      body={t("PublicForm.unavailableBody")}
      homeLabel={t("PublicForm.toHome")}
      subtitle={t("PublicForm.unavailableSubtitle")}
      title={t("PublicForm.unavailableTitle")}
    />
  );
}
