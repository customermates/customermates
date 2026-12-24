import type { AppLocale, ContentLocale } from "./locale-registry";

import { DEFAULT_LOCALE, appLocaleFromLanguageTag, appLocaleOrDefault, isAppLocale } from "./locale-registry";
import { buildLocalePath, stripLocalePrefix } from "./locale-paths";

export const APP_LOCALE_COOKIE_NAME = "APP_LOCALE";
export const CONTENT_LOCALE_COOKIE_NAME = "CONTENT_LOCALE";

export const LOCALE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

export function browserAppLocale(languages: readonly string[]): AppLocale {
  for (const language of languages) {
    const locale = appLocaleFromLanguageTag(language);
    if (locale) return locale;
  }

  return DEFAULT_LOCALE;
}

function isSameOriginPath(path: string): boolean {
  return (
    path.startsWith("/") &&
    !path.startsWith("//") &&
    ![...path].some(
      (character) => character === "\\" || character.trim() === "" || character < " " || character === "\u007f",
    )
  );
}

export function displayLanguageNavigationTarget(locale: unknown, pathname: string): string {
  const suffixStart = pathname.search(/[?#]/);
  const path = suffixStart === -1 ? pathname : pathname.slice(0, suffixStart);
  const unprefixedPath = stripLocalePrefix(path);
  const safe = isSameOriginPath(path) && isSameOriginPath(unprefixedPath);
  const routePath = safe ? unprefixedPath : "/";
  const suffix = safe && suffixStart !== -1 ? pathname.slice(suffixStart) : "";
  if (locale === "system") return `/${routePath.slice(1)}${suffix}`;

  return `/${buildLocalePath(appLocaleOrDefault(locale), routePath).slice(1)}${suffix}`;
}

export function appLocaleReconciliationTarget(
  displayLanguage: unknown,
  currentLocale: string,
  pathname: string,
  systemLocale: AppLocale,
): string | null {
  const desiredLocale = displayLanguage === "system" ? systemLocale : displayLanguage;
  if (!isAppLocale(desiredLocale) || currentLocale === desiredLocale) return null;
  return displayLanguageNavigationTarget(desiredLocale, pathname);
}

export function expiredAppLocaleCookie(): string {
  return `${APP_LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function appLocaleCookie(locale: AppLocale): string {
  return `${APP_LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`;
}

export function contentLocaleCookie(locale: ContentLocale): string {
  return `${CONTENT_LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`;
}

export function appLocaleCookieUpdate(displayLanguage: unknown, cookieHeader: string): string | null {
  if (displayLanguage === null || displayLanguage === undefined) return null;

  const currentValue = cookieHeader
    .split(";")
    .map((entry) => entry.trim().split("="))
    .find(([name]) => name === APP_LOCALE_COOKIE_NAME)?.[1];

  if (!isAppLocale(displayLanguage)) return currentValue === undefined ? null : expiredAppLocaleCookie();
  return currentValue === displayLanguage ? null : appLocaleCookie(displayLanguage);
}
