import { getLocale } from "next-intl/server";

import { AppLink } from "@/components/shared/app-link";
import { shortTitle } from "@/core/content/short-title";
import {
  automationSource,
  blogPostsSource,
  compareSource,
  featurePagesSource,
  forSource,
} from "@/core/fumadocs/source";
import { isMarketingPathPublished } from "@/i18n/locale-registry";
import { type OverviewHref, overviewHrefs } from "./overview-hrefs";

const OVERVIEW_NAMES: Record<OverviewHref, (locale: string) => string | undefined> = {
  "/blog/best-crm-startups": (locale) => blogPostsSource.getPage(["best-crm-startups"], locale)?.data.title,
  "/blog/crm-comparison": (locale) => blogPostsSource.getPage(["crm-comparison"], locale)?.data.title,
  "/blog/crm-for-independent-consultants": (locale) =>
    blogPostsSource.getPage(["crm-for-independent-consultants"], locale)?.data.title,
  "/blog/crm-for-small-business": (locale) => blogPostsSource.getPage(["crm-for-small-business"], locale)?.data.title,
  "/compare": (locale) => compareSource.getPage(["compare"], locale)?.data.title,
  "/features/api": (locale) => featurePagesSource.getPage(["api"], locale)?.data.featureName,
  "/for": (locale) => forSource.getPage(["for"], locale)?.data.title,
  "/n8n-crm": (locale) => automationSource.getPage(["automation"], locale)?.data.title,
};

export async function OverviewLinks({ path }: { path: string }) {
  const locale = await getLocale();
  const links = overviewHrefs(path).flatMap((href) => {
    const name = isMarketingPathPublished(locale, href) ? OVERVIEW_NAMES[href](locale) : undefined;
    return name ? [{ href, name: shortTitle(name) }] : [];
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
