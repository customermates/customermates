import type { NextRequest } from "next/server";

import { defineRouting } from "next-intl/routing";

import { APP_LOCALES, CONTENT_LOCALES, DEFAULT_LOCALE, ROUTING_LOCALES } from "./locale-registry";
import { stripLocalePrefix } from "./locale-paths";

import { legacyWorkspaceEntryHref, workspacePath, workspaceSlugFromPathname } from "../core/navigation/workspace-paths";
import { PUBLIC_TOKEN_ROUTES } from "../core/navigation/public-token-paths";
import { escapeRegExp } from "../core/utils/escape-reg-exp";

export const NOINDEX_PUBLIC_ROUTES = [
  "/auth/signin",
  "/auth/signup",
  "/auth/forgot-password",
  "/auth/reset-password",
] as const;

export const PUBLIC_ROUTES_SEO = [
  "/",
  "/auth/signin",
  "/auth/signup",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/help-and-feedback",
  "/about",
  "/imprint",
  "/privacy",
  "/terms",
  "/subprocessors",
  "/dpa",
  "/blog",
  "/blog/:slug",
  "/features",
  "/features/all",
  "/pricing",
  "/n8n-crm",
  "/compare",
  "/compare/:competitor",
  "/for",
  "/for/:industry",
  "/templates",
  "/templates/:slug",
  "/features/:slug",
  "/affiliate",
  "/docs",
  "/docs/:slug",
] as const;

type PublicSeoRoute = (typeof PUBLIC_ROUTES_SEO)[number];

const NOINDEX_ROUTE_SET: ReadonlySet<string> = new Set<string>([
  ...NOINDEX_PUBLIC_ROUTES,
  "/docs/openapi/:slug",
  "/features/all",
]);

export function isNoindexPublicRoute(route: string): boolean {
  return NOINDEX_ROUTE_SET.has(route);
}

export const SITEMAP_CONTENT_ROUTES: readonly PublicSeoRoute[] = PUBLIC_ROUTES_SEO.filter(
  (route): route is PublicSeoRoute => !NOINDEX_ROUTE_SET.has(route),
);

export const SITEMAP_EXTRA_CONTENT_ROUTES = ["/contact", "/docs/openapi"] as const;

export const HUB_PAGE_ROUTES = [
  "/blog/page/:page",
  "/compare/page/:page",
  "/features/all/page/:page",
  "/for/page/:page",
] as const;

export const AD_LANDING_ROUTES = ["/lp/:slug"] as const;

export const PUBLIC_ROUTES = [
  ...PUBLIC_ROUTES_SEO,
  ...HUB_PAGE_ROUTES,
  "/contact",
  "/styleguide",
  "/styleguide/foundations",
  "/styleguide/building-blocks",
  "/styleguide/patterns",
  "/styleguide/visuals",
  "/auth/pending",
  "/auth/paused",
  "/auth/error",
  "/auth/verify-email",
  "/auth/invitation",
  ...PUBLIC_TOKEN_ROUTES,
  ...AD_LANDING_ROUTES,
  "/notification-emails/turn-off",
  "/docs/openapi/:slug",
  "/docs/openapi",
] as const;

export const PROTECTED_ROUTES = [
  "/auth/mcp-consent",
  "/connect-agent",
  "/dashboard",
  "/legal-update",
  "/onboarding",
  "/onboarding/join",
  "/onboarding/wizard",
  "/open/:area/:preset",
  "/open/:area/:preset/:recordId",
  "/operator/audit",
  "/operator/overview",
  "/operator/usage",
  "/operator/users",
  "/operator/workspaces",
  "/w/:workspace/automations",
  "/w/:workspace/calendar",
  "/w/:workspace/configure",
  "/w/:workspace/dashboard",
  "/w/:workspace/inbox",
  "/w/:workspace/notifications",
  "/w/:workspace/onboarding/wizard",
  "/w/:workspace/records/:typeId",
  "/w/:workspace/records/:typeId/:recordId",
  "/w/:workspace/routines",
  "/w/:workspace/settings/activity",
  "/w/:workspace/settings/agents",
  "/w/:workspace/settings/api-keys",
  "/w/:workspace/settings/billing",
  "/w/:workspace/settings/booking",
  "/w/:workspace/settings/channels",
  "/w/:workspace/settings/connections",
  "/w/:workspace/settings/general",
  "/w/:workspace/settings/incoming-webhooks",
  "/w/:workspace/settings/members",
  "/w/:workspace/settings/profile",
  "/w/:workspace/settings/roles",
  "/w/:workspace/settings/webhook-deliveries",
  "/w/:workspace/settings/webhooks",
  "/w/:workspace/settings/workspaces",
  "/w/:workspace/subscription-expired",
  "/w/:workspace/test/overlays",
  "/w/:workspace/trash",
  "/w/:workspace/wiki",
] as const;

const CONTENT_ROUTES = [
  ...PUBLIC_ROUTES_SEO.filter((route) => !route.startsWith("/auth/")),
  ...HUB_PAGE_ROUTES,
  "/docs/openapi/:slug",
  "/docs/openapi",
] as const;

export const routing = defineRouting({
  locales: ROUTING_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "always",
  localeCookie: false,
  alternateLinks: false,
});

export const appRouting = defineRouting({
  locales: APP_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "always",
  localeCookie: false,
  alternateLinks: false,
});

export const contentRouting = defineRouting({
  locales: CONTENT_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "always",
  localeCookie: false,
  alternateLinks: false,
});

export function isPublicPage(req: NextRequest) {
  return isPublicPathname(req.nextUrl.pathname);
}

export function isPublicPathname(pathname: string) {
  return PUBLIC_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isPublicTokenPathname(pathname: string) {
  return PUBLIC_TOKEN_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isContentPage(req: NextRequest) {
  return isContentPathname(req.nextUrl.pathname);
}

export function isContentPathname(pathname: string) {
  return CONTENT_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isAdLandingPathname(pathname: string) {
  return AD_LANDING_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isMarketingPathname(pathname: string) {
  return isContentPathname(pathname) || EXTRA_CONTENT_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isProtectedPage(req: NextRequest) {
  return isProtectedPathname(req.nextUrl.pathname);
}

export function isProtectedPathname(pathname: string) {
  const decoded = decodePathname(pathname);
  if (decoded === null) return true;
  if (workspaceSlugFromPathname(decoded) !== null) return true;

  const unprefixed = stripLocalePrefix(decoded);
  const candidates =
    legacyWorkspaceEntryHref(unprefixed, "") === null ? [decoded] : [decoded, workspacePath("_", unprefixed)];
  return PROTECTED_ROUTE_PATTERNS.some((pattern) => candidates.some((path) => pattern.test(path)));
}

function decodePathname(pathname: string): string | null {
  try {
    return pathname.split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
}

function buildLocaleAwareRegex(pathWithLeadingSlash: string): RegExp {
  const localePrefix = `(/(${ROUTING_LOCALES.map(escapeRegExp).join("|")}))?`;

  if (pathWithLeadingSlash === "/") return new RegExp(`^${localePrefix}/?$`);

  const escaped = escapeRegExp(pathWithLeadingSlash).replace(/:(\w+)/g, "([^/]+)");

  return new RegExp(`^${localePrefix}${escaped}/?$`, "i");
}

const PUBLIC_ROUTE_PATTERNS: readonly RegExp[] = PUBLIC_ROUTES.map(buildLocaleAwareRegex);

const PUBLIC_TOKEN_ROUTE_PATTERNS: readonly RegExp[] = PUBLIC_TOKEN_ROUTES.map(buildLocaleAwareRegex);

const CONTENT_ROUTE_PATTERNS: readonly RegExp[] = CONTENT_ROUTES.map(buildLocaleAwareRegex);

const AD_LANDING_ROUTE_PATTERNS: readonly RegExp[] = AD_LANDING_ROUTES.map(buildLocaleAwareRegex);

const EXTRA_CONTENT_ROUTE_PATTERNS: readonly RegExp[] = SITEMAP_EXTRA_CONTENT_ROUTES.map(buildLocaleAwareRegex);

const PROTECTED_ROUTE_PATTERNS: readonly RegExp[] = PROTECTED_ROUTES.map(buildLocaleAwareRegex);
