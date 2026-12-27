import { describe, expect, it } from "vitest";

import { problemsOf } from "./rules/finding";
import { pageRoutes, routeFindings } from "./rules/route-classification";

import { PROTECTED_ROUTES, PUBLIC_ROUTES } from "@/i18n/routing";

const PAGE_OF_MISSING_ADDRESSES = "app/[locale]/(protected)/w/[workspace]/[[...missing]]/page.tsx";

describe("route classification", () => {
  const pages = pageRoutes();
  const routes = pages.filter(({ file }) => file !== PAGE_OF_MISSING_ADDRESSES);

  it("leaves out only the page that answers every other address of a workspace", () => {
    expect(pages.length - routes.length).toBe(1);
  });

  it("finds the route tree it classifies", () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it("declares every page once as public or protected, and nothing that does not exist", () => {
    const findings = routeFindings(routes, { publicRoutes: PUBLIC_ROUTES, protectedRoutes: PROTECTED_ROUTES });

    expect(problemsOf(findings)).toEqual([]);
  });
});
