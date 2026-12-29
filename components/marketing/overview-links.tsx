import { getLocale, getTranslations } from "next-intl/server";

import { AppLink } from "@/components/shared/app-link";
import { shortTitle } from "@/core/content/short-title";
import { automationSource, blogPostsSource, forSource } from "@/core/fumadocs/source";
import { type OverviewHref, overviewHrefs } from "./overview-hrefs";

type Props = {
  path: string;
  relatedHrefs: readonly string[];
};

export async function OverviewLinks({ path, relatedHrefs }: Props) {
  const [locale, t] = await Promise.all([getLocale(), getTranslations("ComparePage")]);
  const titles: Record<OverviewHref, string | undefined> = {
    "/blog/crm-comparison": blogPostsSource.getPage(["crm-comparison"], locale)?.data.title,
    "/compare": t("overviewTitle"),
    "/for": forSource.getPage(["for"], locale)?.data.title,
    "/n8n-crm": automationSource.getPage(["automation"], locale)?.data.title,
  };
  const links = overviewHrefs(path).flatMap((href) => {
    const title = relatedHrefs.includes(href) ? undefined : titles[href];
    return title ? [{ href, name: shortTitle(title) }] : [];
  });

  if (links.length === 0) return null;

  return (
    <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
      {links.map(({ href, name }) => (
        <li key={href}>
          <AppLink className="inline-block py-1 text-sm leading-6" href={href}>
            {name}
          </AppLink>
        </li>
      ))}
    </ul>
  );
}
