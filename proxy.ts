import { NextRequest, NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";

import {
  DEFAULT_LOCALE,
  isAppLocale,
  isContentLocale,
  isMarketingPathPublished,
  isPartialMarketingLocale,
} from "./i18n/locale-registry";
import {
  buildLocalePath,
  routingLocaleFromPathname,
  routingLocaleFromUrlSegment,
  stripLocalePrefix,
} from "./i18n/locale-paths";
import { APP_LOCALE_COOKIE_NAME, CONTENT_LOCALE_COOKIE_NAME } from "./i18n/locale-preference";
import { appRouting, contentRouting, isContentPage, isProtectedPage, isPublicPage } from "./i18n/routing";
import { env } from "./env";
import { auth } from "./features/auth/better-auth";
import { CONNECT_AGENT_PATH } from "./core/agent-start/connect-agent-path";
import { BRAND_DOMAIN, CLOUD_ORIGIN } from "./core/config/brand";
import { resolveRequestOrigin } from "./core/config/request-origin";
import { malformedRequestPathResponse } from "./core/api/request-path-error";
import { sessionWriteRefusal } from "./core/api/session-write-origin";
import { markerInputRefusal } from "./core/api/untrusted-marker-input";
import { SYNTHETIC_SEED_USER } from "./core/config/synthetic-seed-user";
import { captureException } from "./core/observability/server";
import { publicTokenPathWithoutTrailingPunctuation } from "./core/navigation/public-token-paths";
import { legacyHubPageRedirect } from "./core/seo/hub-pagination";
import { LANDING_HUBS } from "./core/seo/landing-hubs";
import { NOT_FOUND_PAGE_PATH, isMissingContentPage, type ContentSlugManifest } from "./core/seo/missing-content-page";
import { MINUTE_MS } from "./core/utils/date";
import contentSlugs from "./generated/content-slugs.json";
import { SESSION_HINT_COOKIE_NAME, expiredSessionHintCookie, sessionHintCookie } from "./features/auth/session-hint";
import {
  WORKSPACE_HEADER,
  legacyWorkspaceEntryHref,
  stripWorkspaceApiPrefix,
  workspaceSlugFromApiPathname,
  workspaceSlugFromPathname,
} from "./core/navigation/workspace-paths";

const intlAppMiddleware = createMiddleware(appRouting);
const intlContentMiddleware = createMiddleware(contentRouting);

const NEXT_INTL_LOCALE_HEADER = "X-NEXT-INTL-LOCALE";

const PAGE_METHODS = "GET, HEAD, POST";

const LOCALE_SHAPED_SEGMENT = /^[a-z]{2}(?:-[a-z0-9]{2,8})*$/i;

function preferredAppLocale(req: NextRequest) {
  const value = req.cookies.get(APP_LOCALE_COOKIE_NAME)?.value;
  return isAppLocale(value) ? value : null;
}

function preferredContentLocale(req: NextRequest) {
  const value = req.cookies.get(CONTENT_LOCALE_COOKIE_NAME)?.value;
  return isContentLocale(value) ? value : null;
}

function localeRedirect(locale: string, unprefixedPath: string, base: string | URL, search: string) {
  const target = new URL(buildLocalePath(locale, unprefixedPath), base);
  target.search = search;
  return NextResponse.redirect(target);
}

function isUnprefixedContentPath(req: NextRequest): boolean {
  const pathname = req.nextUrl.pathname;
  if (pathname === "/" || routingLocaleFromPathname(pathname) !== null) return false;
  return !isUnsupportedLocalePrefix(pathname) && isContentPage(req);
}

function negotiateLocale(req: NextRequest, base: string | URL, domain: "app" | "auto" = "auto") {
  const useContentLocale = domain === "auto" && isContentPage(req);

  const preferredLocale = useContentLocale ? preferredContentLocale(req) : preferredAppLocale(req);
  if (preferredLocale) {
    const response = localeRedirect(preferredLocale, req.nextUrl.pathname, base, req.nextUrl.search);
    response.headers.set("vary", "accept-language, cookie");
    return response;
  }

  const negotiateOverLocalesThatCanServeIt = useContentLocale ? intlContentMiddleware : intlAppMiddleware;
  const response = negotiateOverLocalesThatCanServeIt(req);
  if (response.headers.has("location")) response.headers.set("vary", "accept-language, cookie");
  return response;
}

function unprefixedContentRedirect(req: NextRequest, base: string | URL) {
  const negotiated = negotiateLocale(req, base).headers.get("location");
  const readerLocale = negotiated ? routingLocaleFromPathname(new URL(negotiated, base).pathname) : null;
  const locale = isMarketingPathPublished(readerLocale, req.nextUrl.pathname) ? readerLocale : DEFAULT_LOCALE;
  const response = localeRedirect(locale, req.nextUrl.pathname, base, req.nextUrl.search);
  response.headers.set("vary", "accept-language, cookie");
  return response;
}

function isUnsupportedLocalePrefix(pathname: string): boolean {
  const firstSegment = pathname.split("/")[1] ?? "";
  return LOCALE_SHAPED_SEGMENT.test(firstSegment) && routingLocaleFromUrlSegment(firstSegment) === null;
}

function hasNestedLocalePrefix(pathname: string): boolean {
  const secondSegment = pathname.split("/")[2] ?? "";
  return routingLocaleFromUrlSegment(secondSegment) !== null;
}

function isPrefetchRequest(req: NextRequest): boolean {
  return req.headers.has("next-router-prefetch") || req.headers.get("purpose") === "prefetch";
}

function withTrustedWorkspaceHeader(req: NextRequest): NextRequest {
  const pathname = req.nextUrl.pathname;
  const slug = pathname.startsWith("/api/")
    ? workspaceSlugFromApiPathname(pathname)
    : workspaceSlugFromPathname(pathname);
  const headers = new Headers(req.headers);
  headers.delete(WORKSPACE_HEADER);
  if (slug) headers.set(WORKSPACE_HEADER, slug);

  return new NextRequest(req.url, { headers, method: req.method });
}

function forward(req: NextRequest): NextResponse {
  return NextResponse.next({ request: { headers: req.headers } });
}

function forwardApi(req: NextRequest): NextResponse {
  const slug = workspaceSlugFromApiPathname(req.nextUrl.pathname);
  if (!slug) return forward(req);

  const target = req.nextUrl.clone();
  target.pathname = stripWorkspaceApiPrefix(req.nextUrl.pathname, slug);
  return NextResponse.rewrite(target, { request: { headers: req.headers } });
}

function hasSessionCookie(req: NextRequest): boolean {
  return (req.headers.get("cookie") ?? "").includes("app.session_token=");
}

// A client that keeps no cookies (a crawler, a link checker, a cross-site iframe that drops the
// SameSite=Lax session cookie) comes back from the demo sign-in redirect unauthenticated again and
// again. Every automatic sign-in redirect therefore carries the second it was issued. A request that
// returns with a recent marker and still has no session is not signed in again, so the chain ends.
// An older marker can only come from a copied link, so that visit signs in like a fresh one.
const DEMO_SIGN_IN_ATTEMPT_PARAM = "cm_demo_auth";
const DEMO_SIGN_IN_ATTEMPT_WINDOW_MS = 2 * MINUTE_MS;

function isEmbeddedRequest(req: NextRequest): boolean {
  return req.headers.get("sec-fetch-dest") === "iframe";
}

function demoPausedResponse(): NextResponse {
  return new NextResponse(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '<meta http-equiv="refresh" content="20"><title>Customermates demo</title></head>' +
      '<body style="font:16px/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1rem">' +
      "<h1>The demo is being reset</h1><p>We put the example data back in order. This takes a few minutes. " +
      `This page tries again by itself every 20 seconds.</p><p><a href="${CLOUD_ORIGIN}">${BRAND_DOMAIN}</a> · ` +
      '<a href="https://github.com/customermates/customermates">Source on GitHub</a></p></body></html>',
    {
      status: 503,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "60" },
    },
  );
}

async function signInDemoVisitor(req: NextRequest): Promise<Response | null> {
  try {
    const response = await auth.api.signInEmail({
      headers: req.headers,
      body: {
        email: SYNTHETIC_SEED_USER.email,
        password: SYNTHETIC_SEED_USER.password,
        rememberMe: true,
      },
      asResponse: true,
    });
    if (!response.ok) throw new Error("Automatic demo authentication failed");
    return response;
  } catch (error) {
    captureException(error);
    return null;
  }
}

function demoSignInAttemptMarker(): string {
  return String(Math.floor(Date.now() / 1000));
}

function followsRecentDemoSignIn(req: NextRequest): boolean {
  const issuedAtSeconds = Number(req.nextUrl.searchParams.get(DEMO_SIGN_IN_ATTEMPT_PARAM));
  if (!Number.isSafeInteger(issuedAtSeconds) || issuedAtSeconds <= 0) return false;
  return Math.abs(Date.now() - issuedAtSeconds * 1000) <= DEMO_SIGN_IN_ATTEMPT_WINDOW_MS;
}

function appendSetCookieHeaders(response: NextResponse, authResponse: Response): void {
  const headers = authResponse.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const setCookies = headers.getSetCookie?.();

  if (!setCookies) throw new Error("The runtime must support Headers.getSetCookie() for automatic demo authentication");

  for (const cookie of setCookies) response.headers.append("set-cookie", cookie);
}

function notFoundResponse(req: NextRequest, locale: string): NextResponse {
  const headers = new Headers(req.headers);
  headers.set(NEXT_INTL_LOCALE_HEADER, locale);

  return NextResponse.rewrite(new URL(buildLocalePath(locale, NOT_FOUND_PAGE_PATH), req.url), {
    request: { headers },
  });
}

function legacyHubPageResponse(req: NextRequest, locale: string, base: string | URL): NextResponse | null {
  const unprefixedPath = stripLocalePrefix(req.nextUrl.pathname).replace(/\/$/u, "") || "/";
  const hub = LANDING_HUBS.find(({ hubPath }) => hubPath === unprefixedPath);
  if (!hub) return null;

  const resolution = legacyHubPageRedirect(hub.hubPath, req.nextUrl.searchParams);
  if (!resolution) return null;

  if (resolution.kind === "not-found") return notFoundResponse(req, locale);

  return NextResponse.redirect(new URL(buildLocalePath(locale, resolution.href), base), 308);
}

function syncSessionHint(req: NextRequest, response: NextResponse, isAuthenticated: boolean): NextResponse {
  if (req.cookies.has(SESSION_HINT_COOKIE_NAME) === isAuthenticated) return response;

  const secure = req.nextUrl.protocol === "https:" ? "; Secure" : "";
  response.headers.append(
    "set-cookie",
    isAuthenticated ? `${sessionHintCookie()}${secure}` : `${expiredSessionHintCookie()}${secure}`,
  );

  return response;
}

export const SELF_HOSTED_ROBOTS_HEADER = "noindex, nofollow";

const SUPPORTED_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

function methodNotAllowed() {
  return new NextResponse(null, { status: 405, headers: { allow: SUPPORTED_METHODS.join(", ") } });
}

export default async function proxy(incoming: NextRequest) {
  const response = SUPPORTED_METHODS.includes(incoming.method.toUpperCase())
    ? await routeIncomingRequest(incoming)
    : methodNotAllowed();
  if (env.APP_MODE === "self-hosted") response.headers.set("X-Robots-Tag", SELF_HOSTED_ROBOTS_HEADER);
  return response;
}

async function routeIncomingRequest(incoming: NextRequest) {
  const req = withTrustedWorkspaceHeader(incoming);
  const pathname = req.nextUrl.pathname;

  if (isPrefetchRequest(req)) return forward(req);

  const base = resolveRequestOrigin(req.nextUrl.origin, env.AUTH_ALLOWED_HOSTS, env.BASE_URL);

  const isApiRoute = pathname.startsWith("/api");

  if (pathname === "/api/auth/mcp/authorize") {
    const authorizeWithConsent = req.nextUrl.clone();
    authorizeWithConsent.searchParams.set("prompt", "consent");

    let hasValidSession = false;

    if (hasSessionCookie(req)) {
      try {
        const session = await auth.api.getSession({ headers: req.headers });
        hasValidSession = Boolean(session?.session && session.session.expiresAt.getTime() > Date.now());
      } catch {
        hasValidSession = false;
      }
    }

    if (!hasValidSession) {
      const signInUrl = new URL("/auth/signin", base);
      signInUrl.searchParams.set("callbackURL", authorizeWithConsent.pathname + authorizeWithConsent.search);
      return NextResponse.redirect(signInUrl);
    }

    if (req.nextUrl.searchParams.get("prompt") !== "consent") return NextResponse.redirect(authorizeWithConsent);
  }

  if (isApiRoute) {
    return (
      malformedRequestPathResponse(pathname) ??
      sessionWriteRefusal(req, pathname, base) ??
      (await markerInputRefusal(incoming, pathname)) ??
      forwardApi(req)
    );
  }

  if (req.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: { allow: PAGE_METHODS } });

  // A booking, form, shared-page or invitation link pasted at the end of a sentence often reaches us with the
  // full stop or closing bracket inside it. No token contains such a character, so this is always the clean link.
  const cleanTokenPath = publicTokenPathWithoutTrailingPunctuation(pathname);
  if (cleanTokenPath !== null) {
    const target = new URL(cleanTokenPath, base);
    target.search = req.nextUrl.search;
    return NextResponse.redirect(target, 308);
  }

  // Like `/`, a locale-less content URL follows the reader's language, so a German reader of an unprefixed
  // backlink lands on the German page; a request without a language (a crawler) still gets the default locale.
  if (isUnprefixedContentPath(req)) return unprefixedContentRedirect(req, base);

  let session: ProxySession;
  let isAuthenticated = false;

  if (hasSessionCookie(req)) {
    try {
      session = await auth.api.getSession({ headers: req.headers });
      const now = Date.now();
      const isSessionValid = session?.session && session.session.expiresAt.getTime() > now;
      isAuthenticated = Boolean(isSessionValid);
    } catch {
      isAuthenticated = false;
    }
  }

  return syncSessionHint(req, await routePageRequest(req, base, session, isAuthenticated), isAuthenticated);
}

type ProxySession = Awaited<ReturnType<typeof auth.api.getSession>> | undefined;

async function routePageRequest(
  req: NextRequest,
  base: string | URL,
  session: ProxySession,
  isAuthenticated: boolean,
): Promise<NextResponse> {
  const pathname = req.nextUrl.pathname;
  const currentLocale = routingLocaleFromPathname(pathname);

  if (currentLocale === null) {
    if (isUnsupportedLocalePrefix(pathname)) return notFoundResponse(req, DEFAULT_LOCALE);
    return negotiateLocale(req, base, isAuthenticated && pathname === "/" ? "app" : "auto");
  }

  if (hasNestedLocalePrefix(pathname))
    return isContentLocale(currentLocale) ? intlContentMiddleware(req) : intlAppMiddleware(req);

  const isLocaleRootPage = pathname === buildLocalePath(currentLocale, "/");

  // Public marketing pages on the demo host render without a session; minting one for every
  // crawler hit wrote an AuthSession row per request.
  if (env.APP_MODE === "demo" && (!isContentPage(req) || isLocaleRootPage)) {
    const isNonDemoUser = isAuthenticated && session?.user?.email !== SYNTHETIC_SEED_USER.email;

    if ((isNonDemoUser || !isAuthenticated) && !followsRecentDemoSignIn(req)) {
      const signOutResponse = isNonDemoUser ? await auth.api.signOut({ headers: req.headers, asResponse: true }) : null;
      const signInResponse = await signInDemoVisitor(req);
      if (!signInResponse) return demoPausedResponse();

      // Authentication changes the request's cookie state. Redirect once so the
      // protected route is rendered from a fresh request with the new session.
      const target = req.nextUrl.clone();
      target.searchParams.set(DEMO_SIGN_IN_ATTEMPT_PARAM, demoSignInAttemptMarker());

      const response = NextResponse.redirect(target);
      if (signOutResponse) appendSetCookieHeaders(response, signOutResponse);
      appendSetCookieHeaders(response, signInResponse);
      return response;
    }

    // The session stuck, so the marker has done its job: end on the clean URL, which is the one a
    // visitor copies and shares. An iframe keeps its URL hidden and skips this extra hop.
    const keptDemoSession = isAuthenticated && !isNonDemoUser;
    if (
      keptDemoSession &&
      !isLocaleRootPage &&
      !isEmbeddedRequest(req) &&
      req.nextUrl.searchParams.has(DEMO_SIGN_IN_ATTEMPT_PARAM)
    ) {
      const cleanTarget = req.nextUrl.clone();
      cleanTarget.searchParams.delete(DEMO_SIGN_IN_ATTEMPT_PARAM);
      return NextResponse.redirect(cleanTarget);
    }
  }

  if (isAuthenticated && isLocaleRootPage) {
    const appLocale = preferredAppLocale(req) ?? (isAppLocale(currentLocale) ? currentLocale : DEFAULT_LOCALE);
    const target = new URL(buildLocalePath(appLocale, "/dashboard"), base);
    target.search = req.nextUrl.search;
    target.searchParams.delete(DEMO_SIGN_IN_ATTEMPT_PARAM);
    return NextResponse.redirect(target);
  }

  if (env.APP_MODE === "self-hosted" && isLocaleRootPage) {
    const appLocale = preferredAppLocale(req) ?? (isAppLocale(currentLocale) ? currentLocale : DEFAULT_LOCALE);
    return NextResponse.redirect(new URL(buildLocalePath(appLocale, "/auth/signin"), base));
  }

  if (isContentPage(req)) {
    if (isPartialMarketingLocale(currentLocale)) {
      return isMarketingPathPublished(currentLocale, stripLocalePrefix(pathname))
        ? intlAppMiddleware(req)
        : notFoundResponse(req, currentLocale);
    }

    if (!isContentLocale(currentLocale))
      return localeRedirect(DEFAULT_LOCALE, stripLocalePrefix(pathname), base, req.nextUrl.search);

    const legacyHubPage = legacyHubPageResponse(req, currentLocale, base);
    if (legacyHubPage) return legacyHubPage;

    if (isMissingContentPage(stripLocalePrefix(pathname), currentLocale, contentSlugs as ContentSlugManifest))
      return notFoundResponse(req, currentLocale);

    return intlContentMiddleware(req);
  }

  if (!isAppLocale(currentLocale)) {
    const appLocale = preferredAppLocale(req) ?? DEFAULT_LOCALE;
    return localeRedirect(appLocale, stripLocalePrefix(pathname), base, req.nextUrl.search);
  }

  if (isPublicPage(req)) return intlAppMiddleware(req);

  const preferredLocale = preferredAppLocale(req);
  // The public demo uses one shared synthetic account. Its persisted preference
  // must never override the explicit locale requested by an embed URL.
  if (env.APP_MODE !== "demo" && isAuthenticated && preferredLocale && preferredLocale !== currentLocale)
    return localeRedirect(preferredLocale, stripLocalePrefix(pathname), base, req.nextUrl.search);

  if (!isAuthenticated && isProtectedPage(req) && stripLocalePrefix(pathname) !== CONNECT_AGENT_PATH) {
    const signInPath = buildLocalePath(currentLocale, "/auth/signin");
    const signInUrl = new URL(signInPath, base);
    signInUrl.searchParams.set("callbackURL", new URL(req.nextUrl.pathname + req.nextUrl.search, base).toString());
    // A demo visitor whose cookie did not stick must not be signed in again on the sign-in page itself.
    const demoSignInAttempt = req.nextUrl.searchParams.get(DEMO_SIGN_IN_ATTEMPT_PARAM);
    if (env.APP_MODE === "demo" && demoSignInAttempt)
      signInUrl.searchParams.set(DEMO_SIGN_IN_ATTEMPT_PARAM, demoSignInAttempt);

    return NextResponse.redirect(signInUrl);
  }

  const legacyWorkspaceEntry = legacyWorkspaceEntryHref(stripLocalePrefix(pathname), req.nextUrl.search);
  if (legacyWorkspaceEntry && isProtectedPage(req))
    return NextResponse.redirect(new URL(buildLocalePath(currentLocale, legacyWorkspaceEntry), base));

  return intlAppMiddleware(req);
}

export const config = {
  matcher: [
    {
      /*
       * Exclude paths:
       * - og (Open Graph image route)
       * - .well-known (Vercel Workflow SDK + OAuth discovery routes, must bypass auth/i18n)
       * - file content (the matchers below retain workspace forwarding for session-only requests)
       * - _next/static, _next/image (Next.js internal)
       * - _vercel (Vercel internal routes)
       * - Files with extensions (images, scripts, etc.), except API paths such as attachment file names
       * - favicon.ico, sitemap.xml, robots.txt (metadata files)
       *
       * Prefetch requests also pass through so their workspace header is derived from the URL.
       */
      source:
        "/((?!og(?:/|$)|\\.well-known(?:/|$)|api/(?:w/[^/]+/)?v1/files/[^/]+/content/?$|_next/static|_next/image|_vercel|favicon\\.ico|sitemap\\.xml|robots\\.txt|(?!api/).*\\.[a-z0-9]+$).*)",
    },
    {
      source: "/api/v1/files/:id/content",
      missing: [
        { type: "header", key: "x-api-key" },
        { type: "header", key: "authorization", value: "[Bb][Ee][Aa][Rr][Ee][Rr] .*" },
        { type: "query", key: "token", value: ".+" },
      ],
    },
    {
      source: "/api/w/:workspace/v1/files/:id/content",
      missing: [
        { type: "header", key: "x-api-key" },
        { type: "header", key: "authorization", value: "[Bb][Ee][Aa][Rr][Ee][Rr] .*" },
        { type: "query", key: "token", value: ".+" },
      ],
    },
  ],
};
