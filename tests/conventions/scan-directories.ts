import { isTestPath, repoFiles } from "./walk";

export const UI_DIRECTORIES = ["app", "components", "features", "ee"];

export const APPLICATION_DIRECTORIES = [
  ...UI_DIRECTORIES,
  "core",
  "workflows",
  "i18n",
  "constants",
  "hooks",
  "packages",
];

/** Mails, pictures for links, answers of the API and the gallery for the tests: drawn, but on no page of the product. */
const NO_PAGE_PREFIXES = ["app/[locale]/(protected)/w/[workspace]/test/", "app/api/", "app/og/", "components/emails/"];

/** The public pages have parts and a look of their own; everything else draws the app. */
const PUBLIC_PREFIXES = [
  "app/[locale]/(static)/",
  "app/[locale]/(public)/",
  "app/[locale]/(entry)/",
  "app/[locale]/(visitor)/",
  "components/docs/",
  "components/marketing/",
  "components/acquisition/",
  "components/seo/",
  "app/components/acquisition/",
  "app/components/public-navigation/",
  "app/components/footer/",
  "app/components/navigation/public-scrollport",
];

export const isPublicFile = (file: string) => PUBLIC_PREFIXES.some((prefix) => file.startsWith(prefix));

/** Every file that takes part in drawing a page, public or not. */
export function pageFiles(): string[] {
  return repoFiles([...UI_DIRECTORIES, "constants"], /\.tsx?$/).filter(
    (file) => !isTestPath(file) && !NO_PAGE_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
}
