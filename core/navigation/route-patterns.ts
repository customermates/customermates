import { escapeRegExp } from "../utils/escape-reg-exp";

export function decodePathname(pathname: string): string | null {
  try {
    return pathname.split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
}

function routePattern(route: string, localePrefix: string): RegExp {
  if (route === "/") return new RegExp(`^${localePrefix}/?$`);

  const path = escapeRegExp(route).replace(/:(\w+)/g, "([^/]+)");
  return new RegExp(`^${localePrefix}${path}/?$`, "i");
}

export function routePatterns(routes: readonly string[], locales: readonly string[]): readonly RegExp[] {
  const localePrefix = `(/(${locales.map(escapeRegExp).join("|")}))?`;
  return routes.map((route) => routePattern(route, localePrefix));
}

export function matchesAny(patterns: readonly RegExp[], pathname: string): boolean {
  return patterns.some((pattern) => pattern.test(pathname));
}
