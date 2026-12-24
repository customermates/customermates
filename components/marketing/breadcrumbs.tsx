import { getLocale, getTranslations } from "next-intl/server";

import { JsonLd } from "@/components/seo/json-ld";
import { AppLink } from "@/components/shared/app-link";
import { HIT_HEIGHT_CLASS } from "@/components/ui/hit-area";
import { breadcrumbListSchema } from "@/core/seo/schemas";
import { cn } from "@/core/utils/cn";
import { buildLocalePath } from "@/i18n/locale-registry";

type Props = {
  items: readonly { name: string; path: string }[];
};

export async function Breadcrumbs({ items }: Props) {
  const [locale, t] = await Promise.all([getLocale(), getTranslations()]);
  const trail = [{ name: t("StructuredData.breadcrumb.home"), path: "/" }, ...items];

  return (
    <nav aria-label={t("Common.ariaLabels.breadcrumb")}>
      <JsonLd
        schema={breadcrumbListSchema(trail.map(({ name, path }) => ({ name, path: buildLocalePath(locale, path) })))}
      />

      <ol className="mk-caption flex gap-2">
        {trail.map((item, index) =>
          index === trail.length - 1 ? (
            <li key={item.path} className="truncate">
              <span aria-current="page">{item.name}</span>
            </li>
          ) : (
            <li key={item.path} className="flex shrink-0 gap-2">
              <AppLink
                appearance="unstyled"
                className={cn(HIT_HEIGHT_CLASS, "transition-colors hover:text-foreground")}
                href={item.path}
              >
                {item.name}
              </AppLink>

              <span aria-hidden>/</span>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}
