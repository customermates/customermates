import { describe, expect, it } from "vitest";

import { problemsOf } from "../finding";
import { appRoute, routeFindings, type DeclaredRoutes } from "../route-classification";

const PAGES = [
  "app/[locale]/(public)/page.tsx",
  "app/[locale]/(public)/articles/[slug]/page.tsx",
  "app/[locale]/(protected)/account/page.tsx",
];

const DECLARED = { publicRoutes: ["/", "/articles/:slug"], protectedRoutes: ["/account"] };

const found = (more: readonly string[] = [], declared: Partial<DeclaredRoutes> = {}) =>
  problemsOf(routeFindings([...PAGES, ...more].map(appRoute), { ...DECLARED, ...declared }));

describe("the address of a route file", () => {
  it("leaves out the language and the groups and names the parameters", () => {
    expect(appRoute("app/[locale]/(protected)/orders/[orderId]/(tabs)/notes/page.tsx")).toEqual({
      file: "app/[locale]/(protected)/orders/[orderId]/(tabs)/notes/page.tsx",
      group: "protected",
      route: "/orders/:orderId/notes",
    });
    expect(appRoute("app/api/site/[...path]/route.ts")).toMatchObject({ group: null, route: "/api/site/:path" });
  });
});

describe("the lists of routes", () => {
  it("accept pages that are declared once", () => {
    expect(found()).toEqual([]);
  });

  it("miss a page that nobody declared", () => {
    expect(found(["app/[locale]/(public)/prices/page.tsx"])).toEqual([
      "app/[locale]/(public)/prices/page.tsx is declared neither public nor protected as /prices",
    ]);
  });

  it("need no entry for a page below a public prefix", () => {
    const page = "app/[locale]/(public)/access/[token]/invoice/route.ts";

    expect(found([page], { publicPrefixes: ["/access/"] })).toEqual([]);
    expect(found([page])).toHaveLength(1);
  });

  it("have to protect every page of the protected group", () => {
    expect(
      found(["app/[locale]/(protected)/orders/page.tsx"], { publicRoutes: [...DECLARED.publicRoutes, "/orders"] }),
    ).toEqual(["app/[locale]/(protected)/orders/page.tsx lies in (protected), but /orders is not declared protected"]);
  });

  it("name no route without a page and none twice", () => {
    expect(found([], { publicRoutes: ["/", "/articles/:slug", "/gone"] })).toEqual([
      "/gone is declared, but no page has this address",
    ]);
    expect(found([], { publicRoutes: ["/", "/articles/:slug", "/account"] })).toEqual([
      "/account is declared more than once",
    ]);
  });

  it("cannot name a slot, an intercepted route or the rest of a path", () => {
    const pages = [
      "app/[locale]/(public)/@dialog/page.tsx",
      "app/[locale]/(public)/photos/(.)open/page.tsx",
      "app/[locale]/(public)/files/[...path]/page.tsx",
      "app/[locale]/(public)/files/[[...path]]/page.tsx",
    ];

    expect(found(pages)).toEqual(pages.map((page) => `${page} has a segment that a list of routes cannot name`));
  });
});
