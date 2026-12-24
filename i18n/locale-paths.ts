import { DEFAULT_LOCALE, LOCALE_PREFIX, ROUTING_LOCALES, type RoutingLocale } from "./locale-registry";

export function routingLocaleFromUrlSegment(value: string): RoutingLocale | null {
  return ROUTING_LOCALES.find((locale) => locale.toLowerCase() === value.toLowerCase()) ?? null;
}

export function routingLocaleFromPathname(pathname: string): RoutingLocale | null {
  const firstSegment = pathname.split("/")[1];
  return firstSegment ? routingLocaleFromUrlSegment(firstSegment) : null;
}

export function stripLocalePrefix(pathname: string): string {
  const locale = routingLocaleFromPathname(pathname);
  if (locale === null) return pathname;
  const remainder = pathname.slice(locale.length + 1);
  return remainder === "" ? "/" : remainder;
}

export function prefixedLocalePath(locale: string, routePath: string): string {
  return routePath === "/" ? `/${locale}` : `/${locale}${routePath}`;
}

export function buildLocalePath(locale: string, routePath: string): string {
  if (LOCALE_PREFIX === "as-needed" && locale === DEFAULT_LOCALE) return routePath;
  return prefixedLocalePath(locale, routePath);
}
