import { buildLocalePath, prefixedLocalePath } from "../../i18n/locale-paths";
import { DEFAULT_LOCALE } from "../../i18n/locale-registry";

export type PermanentRedirect = {
  source: string;
  destination: string;
  permanent: true;
};

export function permanentAliasRedirects(
  aliases: Readonly<Record<string, string>>,
  locales: readonly string[],
): PermanentRedirect[] {
  return Object.entries(aliases).flatMap(([retired, survivor]) => [
    ...locales.map((locale) => ({
      source: prefixedLocalePath(locale, retired),
      destination: buildLocalePath(locale, survivor),
      permanent: true as const,
    })),
    {
      source: retired,
      destination: buildLocalePath(DEFAULT_LOCALE, survivor),
      permanent: true as const,
    },
  ]);
}
