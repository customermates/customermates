import { describe, expect, it } from "vitest";

import { problemsOf } from "./rules/finding";
import { pageRoutes, routeFindings } from "./rules/route-classification";

import { PROTECTED_ROUTES, PUBLIC_ROUTES } from "@/i18n/routing";

describe("route classification", () => {
  const routes = pageRoutes();

  it("finds the route tree it classifies", () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it("declares every page once as public or protected, and nothing that does not exist", () => {
    const findings = routeFindings(routes, { publicRoutes: PUBLIC_ROUTES, protectedRoutes: PROTECTED_ROUTES });

    expect(problemsOf(findings)).toEqual([]);
  });
});
