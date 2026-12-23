import type { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";
import { NextRequest as NextRequestValue } from "next/server";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud" as const,
  AUTH_ALLOWED_HOSTS: ["localhost:4000"],
  BASE_URL: "http://localhost:4000",
}));

vi.mock("@/i18n/locale-registry", () => {
  type Capabilities = {
    offeredAsDisplayLanguage: boolean;
    offeredAsFormattingLocale: boolean;
    hasPublishedContent: boolean;
    formattingTag: string;
    flagCode: string;
    validationTag: string;
    marketingPaths: "all" | readonly string[];
  };

  const registry: Record<string, Capabilities> = {
    en: {
      offeredAsDisplayLanguage: true,
      offeredAsFormattingLocale: true,
      hasPublishedContent: true,
      formattingTag: "en-US",
      flagCode: "us",
      validationTag: "en",
      marketingPaths: "all",
    },
    de: {
      offeredAsDisplayLanguage: true,
      offeredAsFormattingLocale: true,
      hasPublishedContent: true,
      formattingTag: "de-DE",
      flagCode: "de",
      validationTag: "de",
      marketingPaths: "all",
    },
    fr: {
      offeredAsDisplayLanguage: true,
      offeredAsFormattingLocale: true,
      hasPublishedContent: false,
      formattingTag: "fr-FR",
      flagCode: "fr",
      validationTag: "fr",
      marketingPaths: [],
    },
    nl: {
      offeredAsDisplayLanguage: false,
      offeredAsFormattingLocale: false,
      hasPublishedContent: true,
      formattingTag: "nl-NL",
      flagCode: "nl",
      validationTag: "nl",
      marketingPaths: "all",
    },
    it: {
      offeredAsDisplayLanguage: true,
      offeredAsFormattingLocale: true,
      hasPublishedContent: false,
      formattingTag: "it-IT",
      flagCode: "it",
      validationTag: "it",
      marketingPaths: ["/", "/pricing"],
    },
  };

  const isRoutingLocale = (value: unknown): value is string =>
    typeof value === "string" && Object.prototype.hasOwnProperty.call(registry, value);
  const isAppLocale = (value: unknown) => isRoutingLocale(value) && registry[value].offeredAsDisplayLanguage;
  const isContentLocale = (value: unknown) => isRoutingLocale(value) && registry[value].hasPublishedContent;
  const isPartialMarketingLocale = (value: unknown) => {
    if (!isRoutingLocale(value) || isContentLocale(value)) return false;
    const paths = registry[value].marketingPaths;
    return paths !== "all" && paths.length > 0;
  };
  const isMarketingPathPublished = (value: unknown, routePath: string) => {
    if (isContentLocale(value)) return value !== "nl" || routePath !== "/blog/crm-with-linkedin-and-email";
    if (!isPartialMarketingLocale(value)) return false;
    const paths = registry[value as string].marketingPaths;
    return paths !== "all" && paths.includes(routePath.replace(/\/+$/u, "") || "/");
  };
  const ROUTING_LOCALES = Object.keys(registry);

  return {
    LOCALE_REGISTRY: registry,
    ROUTING_LOCALES,
    APP_LOCALES: ROUTING_LOCALES.filter(isAppLocale),
    CONTENT_LOCALES: ROUTING_LOCALES.filter(isContentLocale),
    DEFAULT_LOCALE: "en",
    isRoutingLocale,
    isAppLocale,
    isContentLocale,
    isPartialMarketingLocale,
    isMarketingPathPublished,
    appLocaleOrDefault: (value: unknown) => (isAppLocale(value) ? value : "en"),
    contentLocaleOrDefault: (value: unknown) => (isContentLocale(value) ? value : "en"),
    appLocaleFromLanguageTag: (value: string) => {
      const base = value.toLowerCase().split("-")[0];
      return ROUTING_LOCALES.find((locale) => isAppLocale(locale) && locale === base) ?? null;
    },
    formattingTagFor: (locale: string) => registry[locale].formattingTag,
    flagCodeFor: (locale: string) => registry[locale].flagCode,
    routingLocaleFromUrlSegment: (value: string) =>
      ROUTING_LOCALES.find((locale) => locale.toLowerCase() === value.toLowerCase()) ?? null,
    routingLocaleFromPathname: (pathname: string) => {
      const segment = pathname.split("/")[1];
      return ROUTING_LOCALES.find((locale) => locale.toLowerCase() === segment?.toLowerCase()) ?? null;
    },
    stripLocalePrefix: (pathname: string) => {
      const segment = pathname.split("/")[1];
      if (!isRoutingLocale(segment)) return pathname;
      const remainder = pathname.slice(segment.length + 1);
      return remainder === "" ? "/" : remainder;
    },
    buildLocalePath: (locale: string, routePath: string) =>
      routePath === "/" ? `/${locale}` : `/${locale}${routePath}`,
  };
});

vi.mock("@/env", () => ({ env: mockEnv }));

vi.mock("@/features/auth/better-auth", () => ({
  auth: {
    api: { getSession: vi.fn(), signInEmail: vi.fn(), signOut: vi.fn() },
  },
}));

vi.mock("next-intl/middleware", async () => {
  const { NextResponse } = await import("next/server");

  return {
    default: (config: { locales: readonly string[]; defaultLocale: string }) => (incoming: NextRequest) => {
      const { pathname } = incoming.nextUrl;
      const firstSegment = pathname.split("/")[1] ?? "";

      if (config.locales.includes(firstSegment)) return NextResponse.next();

      const caseMatch = config.locales.find((locale) => locale.toLowerCase() === firstSegment.toLowerCase());
      if (caseMatch) {
        const normalised = `/${caseMatch}${pathname.slice(firstSegment.length + 1)}`;
        return NextResponse.redirect(new URL(normalised, incoming.nextUrl.origin), 307);
      }

      const accepted = (incoming.headers.get("accept-language") ?? "")
        .split(",")
        .map((entry) => entry.split(";")[0].trim().toLowerCase().split("-")[0])
        .filter(Boolean);
      const negotiated = accepted.find((tag) => config.locales.includes(tag)) ?? config.defaultLocale;

      return NextResponse.redirect(new URL(`/${negotiated}${pathname}`, incoming.nextUrl.origin), 307);
    },
  };
});

import proxy from "@/proxy";
import { PROTECTED_ROUTES, appRouting, contentRouting, routing } from "@/i18n/routing";

function request(pathname: string, acceptLanguage?: string): NextRequest {
  return new NextRequestValue(`http://localhost:4000${pathname}`, {
    headers: acceptLanguage ? { "accept-language": acceptLanguage } : undefined,
  });
}

async function call(pathname: string, acceptLanguage?: string) {
  const response = await proxy(request(pathname, acceptLanguage));
  return {
    status: response.status,
    location: response.headers.get("location"),
    response,
  };
}

const PATHS = [
  "/",
  "/pricing",
  "/en",
  "/de",
  "/fr",
  "/nl",
  "/en/pricing",
  "/fr/pricing",
  "/nl/pricing",
  "/en/dashboard",
  "/fr/dashboard",
  "/nl/dashboard",
  "/es/pricing",
  "/zz",
  "/EN/blog",
  "/en/auth/signin",
  "/fr/auth/signin",
  "/en/this-page-does-not-exist",
  "/de/contacts/40000000-0000-4000-8000-000000000001",
];

describe("locale routing configuration", () => {
  it("recognises every routing locale as a url prefix", () => {
    expect([...routing.locales].sort()).toEqual(["de", "en", "fr", "it", "nl"]);
  });

  it("negotiates only into locales that have published content", () => {
    expect([...contentRouting.locales].sort()).toEqual(["de", "en", "nl"]);
    expect(
      contentRouting.locales,
      "an application-only locale must not be reachable by content negotiation",
    ).not.toContain("fr");
  });

  it("routes application pages only through application locales", () => {
    expect([...appRouting.locales].sort()).toEqual(["de", "en", "fr", "it"]);
    expect(appRouting.locales).not.toContain("nl");
  });

  it("leaves alternate-language headers to the html metadata", () => {
    expect(routing.alternateLinks).toBe(false);
    expect(contentRouting.alternateLinks).toBe(false);
  });
});

describe("proxy locale routing", () => {
  it("preserves hub queries while falling back to a published content locale", async () => {
    for (const query of ["page=1&utm_source=proof", "page=4", "page=2"]) {
      const fallback = await call(`/fr/blog?${query}`);
      expect(fallback.status, query).toBe(307);
      expect(fallback.location, query).toBe(`http://localhost:4000/en/blog?${query}`);
    }
  });

  it("never answers a locale redirect permanently", async () => {
    for (const path of PATHS) {
      const { status } = await call(path);
      expect(status, `${path} permanence`).not.toBe(308);
      expect(status, `${path} returned a 301`).not.toBe(301);
    }
  });

  it("sends an unprefixed content path to the reader's content locale, and a reader without one to English", async () => {
    for (const path of [
      "/docs",
      "/docs/webhooks",
      "/docs/self-hosting",
      "/blog/crm-app",
      "/pricing",
      "/features/all",
    ]) {
      for (const [acceptLanguage, locale] of [
        [undefined, "en"],
        ["de-DE,de;q=0.9", "de"],
        ["nl-NL,nl;q=0.9", "nl"],
      ] as const) {
        const { status, location, response } = await call(path, acceptLanguage);
        expect(status, `${path} ${acceptLanguage ?? ""}`).toBe(307);
        expect(location, `${path} ${acceptLanguage ?? ""}`).toBe(`http://localhost:4000/${locale}${path}`);
        expect(response.headers.get("vary"), "a negotiated target must vary by request").toBe(
          "accept-language, cookie",
        );
      }
    }
  });

  it("sends a reader to English when an article does not exist in their language", async () => {
    for (const [acceptLanguage, locale] of [
      ["nl-NL,nl;q=0.9", "en"],
      ["de-DE,de;q=0.9", "de"],
    ] as const) {
      const { status, location } = await call("/blog/crm-with-linkedin-and-email", acceptLanguage);
      expect(status, acceptLanguage).toBe(307);
      expect(location, acceptLanguage).toBe(`http://localhost:4000/${locale}/blog/crm-with-linkedin-and-email`);
    }
  });

  it("keeps the query string on the locale redirect", async () => {
    const { status, location } = await call("/blog?page=2&utm_source=proof");
    expect(status).toBe(307);
    expect(location).toBe("http://localhost:4000/en/blog?page=2&utm_source=proof");
  });

  it("keeps the site root as the language-negotiating x-default entry point", async () => {
    const german = await call("/", "de-DE,de;q=0.9");
    expect(german.status).toBe(307);
    expect(german.location).toMatch(/^http:\/\/localhost:4000\/de\/?$/);
    expect(german.response.headers.get("vary")).toBe("accept-language, cookie");

    const english = await call("/");
    expect(english.status).toBe(307);
    expect(english.location).toMatch(/^http:\/\/localhost:4000\/en\/?$/);
  });

  it("404s an unsupported locale prefix instead of redirecting", async () => {
    for (const path of ["/es/pricing", "/zz", "/pt-br/pricing", "/en-US/pricing"]) {
      const { response, status, location } = await call(path);
      expect(location, `${path} must not redirect into a URL we may later serve`).toBeNull();
      expect(status, `${path} should fall through to the app router`).toBe(200);
      expect(response.headers.get("x-middleware-rewrite"), `${path} should render the localized 404`).toBe(
        "http://localhost:4000/en/_missing-page",
      );
    }
  });

  it("lets nested locale prefixes fall through to the app router", async () => {
    for (const path of ["/de/de", "/en/en", "/de/en", "/en/de"]) {
      const { status, location } = await call(path);
      expect(location, `${path} must not redirect to sign-in`).toBeNull();
      expect(status, `${path} should fall through to the app router`).toBe(200);
    }
  });

  it("negotiates the unprefixed root into a content locale only", async () => {
    const french = await call("/", "fr-FR,fr;q=0.9");
    expect(french.status).toBe(307);
    expect(french.location, "an application-only locale must never be an auto-detect target").toMatch(
      /^http:\/\/localhost:4000\/en\/?$/,
    );

    const dutch = await call("/", "nl-NL,nl;q=0.9");
    expect(dutch.location, "a content locale remains negotiable").toMatch(/^http:\/\/localhost:4000\/nl\/?$/);
  });

  it("negotiates an unprefixed application path into any routing locale", async () => {
    const subscription = await call("/settings/billing", "fr-FR,fr;q=0.9");
    expect(subscription.status).toBe(307);
    expect(
      subscription.location,
      "an application page exists in every routing locale, so the reader keeps their own language",
    ).toContain("/fr/settings/billing");
    expect(subscription.response.headers.get("vary")).toBe("accept-language, cookie");

    const contact = await call("/contact", "fr-FR,fr;q=0.9");
    expect(contact.location, "a public page outside the content set is still an application page").toContain(
      "/fr/contact",
    );
  });

  it("normalises a mixed-case prefix of a known locale", async () => {
    const { status, location } = await call("/EN/blog");
    expect(status).toBe(307);
    expect(location).toContain("/en/blog");
  });

  it("sends an application-only locale root to the default locale homepage", async () => {
    const { status, location } = await call("/fr");
    expect(status).toBe(307);
    expect(location).toContain("/en");
    expect(location).not.toContain("/fr");
  });

  it("serves a partial marketing locale only on its published paths", async () => {
    for (const path of ["/it", "/it/pricing"]) {
      const { status, location, response } = await call(path);
      expect(location, `${path} should render, not redirect`).toBeNull();
      expect(status).toBe(200);
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    }

    for (const path of ["/it/blog", "/it/for/smb", "/it/docs"]) {
      const { location, response } = await call(path);
      expect(location, `${path} must not fall back to another language`).toBeNull();
      expect(response.headers.get("x-middleware-rewrite"), `${path} should render the localized 404`).toBe(
        "http://localhost:4000/it/_missing-page",
      );
    }

    const dashboard = await call("/it/dashboard");
    expect(dashboard.status).toBe(307);
    expect(dashboard.location).toContain("/it/auth/signin");
  });

  it("serves the locale root of a content locale", async () => {
    for (const path of ["/en", "/de", "/nl"]) {
      const { status, location } = await call(path);
      expect(location, `${path} should render, not redirect`).toBeNull();
      expect(status).toBe(200);
    }
  });

  it("keeps protected routes reachable in every application locale", async () => {
    for (const locale of ["en", "de", "fr"]) {
      const { status, location } = await call(`/${locale}/dashboard`);
      expect(status, `/${locale}/dashboard should redirect an anonymous visitor to sign-in`).toBe(307);
      expect(location).toContain(`/${locale}/auth/signin`);
    }

    const contentOnly = await call("/nl/dashboard");
    expect(contentOnly.status).toBe(307);
    expect(contentOnly.location).toContain("/en/dashboard");
    expect(contentOnly.location).not.toContain("/nl/auth/signin");

    const germanRecords = await call("/de/w/small-business/records/40000000-0000-4000-8000-000000000002");
    expect(germanRecords.status).toBe(307);
    expect(germanRecords.location).toContain("/de/auth/signin");
  });

  it("answers a signed-out request for a path no route serves through the app router instead of sign-in", async () => {
    for (const path of [
      "/en/this-page-does-not-exist",
      "/de/profile/nope",
      "/en/profile",
      "/en/operator",
      "/en/records/40000000-0000-4000-8000-000000000002/40000000-0000-4000-8000-000000000001/extra",
    ]) {
      const { status, location } = await call(path);
      expect(location, `${path} must not redirect to sign-in`).toBeNull();
      expect(status, `${path} should fall through to the app router`).toBe(200);
    }
  });

  it("keeps every declared protected route behind sign-in, detail pages and their queries included", async () => {
    for (const route of PROTECTED_ROUTES) {
      const path = `/de${route.replace(":id", "40000000-0000-4000-8000-000000000001")}?tab=x`;
      const { status, location } = await call(path);
      expect(status, `${path} should redirect an anonymous visitor to sign-in`).toBe(307);
      expect(location, path).toContain("/de/auth/signin?callbackURL=");
      expect(decodeURIComponent(location ?? ""), path).toContain(path);
    }
  });

  it("matches a percent-encoded protected path on its decoded form and fails closed on broken encoding", async () => {
    for (const path of [
      "/en/%64ashboard",
      "/en/%77/small-business/records/40000000-0000-4000-8000-000000000002",
      "/en/dash%E0%A4%A",
    ]) {
      const { status, location } = await call(path);
      expect(status, `${path} should redirect to sign-in`).toBe(307);
      expect(location, path).toContain("/en/auth/signin");
    }
  });

  it("terminates within a bounded number of hops", async () => {
    for (const path of PATHS) {
      let current = path;

      for (let hop = 0; hop < 5; hop += 1) {
        const { status, location } = await call(current);
        if (status < 300 || status >= 400 || !location) break;
        const next = new URL(location, "http://localhost:4000").pathname;
        expect(next, `${path} redirects to itself`).not.toBe(current);
        current = next;
        expect(hop, `${path} did not settle within 5 hops`).toBeLessThan(4);
      }
    }
  });
});
