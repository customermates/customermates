import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const filesUnder = (directory: string): string[] =>
  readdirSync(resolve(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });

const protectedRoot = "app/[locale]/(protected)";
const protectedPages = filesUnder(protectedRoot)
  .filter((path) => path.endsWith("/page.tsx"))
  .map((path) => path.slice(protectedRoot.length + 1))
  .filter((path) => !path.startsWith("w/[workspace]/test/"))
  .sort();
// An entry page that only resolves where to go and redirects renders nothing a loader could stand in
// for. Its loader would commit a 200 with a "Loading page" shell before redirect() runs, so the redirect
// reaches the browser as a client navigation or a meta refresh instead of a 307: a visitor whose
// JavaScript is slow, blocked or failing stays on that shell. The public demo lands on /dashboard.
const redirectOnlyPages = [
  "dashboard/page.tsx",
  "w/[workspace]/routines/page.tsx",
  "open/[area]/[preset]/page.tsx",
  "open/[area]/[preset]/[recordId]/page.tsx",
  "w/[workspace]/settings/(account)/booking/page.tsx",
  "w/[workspace]/settings/(account)/channels/page.tsx",
  "w/[workspace]/settings/(account)/api-keys/page.tsx",
] as const;
const inPageLoadingPages = [
  {
    page: "w/[workspace]/records/[typeId]/page.tsx",
    fallback: "RecordsRouteLoading",
    loader: "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/records-route-loading.tsx",
  },
  {
    page: "w/[workspace]/records/[typeId]/[recordId]/page.tsx",
    fallback: "EntityDetailRouteLoading",
    loader: "components/entity-detail/entity-detail-route-loading.tsx",
  },
] as const;
// It answers every address that no other page has, always with 404. A loader would answer with 200 first.
const missingPage = "w/[workspace]/[[...missing]]/page.tsx";
const protectedLoaders = protectedPages
  .filter((page) => page !== missingPage)
  .filter((page) => !(redirectOnlyPages as readonly string[]).includes(page))
  .filter((page) => !inPageLoadingPages.some((entry) => entry.page === page))
  .map((page) => join(protectedRoot, dirname(page), "loading.tsx"));

const operatorListPage = "app/[locale]/(protected)/w/[workspace]/operator/components/operator-list-page.tsx";

const pageStateOwner = (pageView: string) =>
  read(pageView).includes("<OperatorListPage") ? operatorListPage : pageView;

const collectionViews = [
  operatorListPage,
  "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/records-page-view.tsx",
  "app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/user/members-page-view.tsx",
  "app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/role/roles-page-view.tsx",
  "app/[locale]/(protected)/w/[workspace]/automations/components/automations-page-view.tsx",
  "app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhooks-page-view.tsx",
  "app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhook-deliveries-page-view.tsx",
] as const;

const pureSkeletons = [
  "components/data-view/data-view-skeleton.tsx",
  "components/entity-detail/entity-detail-page-skeleton.tsx",
  "components/forms/settings-form-skeleton.tsx",
  "components/shared/centered-card-page-skeleton.tsx",
  "app/[locale]/(protected)/w/[workspace]/configure/components/configure-graph-skeleton.tsx",
  "app/[locale]/(protected)/w/[workspace]/dashboard/components/dashboard-page-skeleton.tsx",
  "app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-skeletons.tsx",
  "app/[locale]/(protected)/w/[workspace]/inbox/components/inbox-page-skeleton.tsx",
  "components/activities/activity-timeline-skeleton.tsx",
] as const;

const featureSkeletons = [
  "app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts-page-skeleton.tsx",
  "app/[locale]/(protected)/w/[workspace]/settings/(account)/components/profile-settings-page-skeleton.tsx",
  "app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/subscription/subscription-page-skeleton.tsx",
  "app/[locale]/(protected)/onboarding/wizard/components/onboarding-page-skeleton.tsx",
] as const;

const exhaustiveResourceOwners = [
  ["app/[locale]/(protected)/w/[workspace]/dashboard/components/dashboard-page-view.tsx", "switch (pageState)"],
  ["app/[locale]/(protected)/w/[workspace]/settings/(account)/components/api-keys-section.tsx", "switch (pageState)"],
  ["app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts-section.tsx", "switch (pageState)"],
  ["app/[locale]/(protected)/w/[workspace]/inbox/components/inbox-list.tsx", "switch (pageState)"],
  ["app/[locale]/(protected)/w/[workspace]/inbox/components/thread-panel.tsx", "switch (pageState.status)"],
  ["app/[locale]/(protected)/w/[workspace]/wiki/components/wiki-page-view.tsx", "switch (pageState)"],
] as const;

const UNREVIEWED_DELEGATION = "owns no page-state switch; whether a child renders it for every state is not reviewed";

const PAGE_VIEW_SWITCH_EXCEPTIONS = new Map([
  ["app/[locale]/(protected)/w/[workspace]/operator/components/usage/operator-usage-page-view.tsx", UNREVIEWED_DELEGATION],
  ["app/[locale]/(protected)/w/[workspace]/calendar/components/planner-page-view.tsx", UNREVIEWED_DELEGATION],
  ["app/[locale]/(protected)/w/[workspace]/configure/components/configure-page-view.tsx", UNREVIEWED_DELEGATION],
  ["app/[locale]/(protected)/w/[workspace]/notifications/components/notifications-page-view.tsx", UNREVIEWED_DELEGATION],
  ["app/[locale]/(protected)/w/[workspace]/settings/(account)/components/workspaces-page-view.tsx", UNREVIEWED_DELEGATION],
  ["app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connections-page-view.tsx", UNREVIEWED_DELEGATION],
  ["app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/activity/activity-page-view.tsx", UNREVIEWED_DELEGATION],
]);

describe("page-state ownership", () => {
  it("gives every protected product route a direct feature or family loader", () => {
    for (const path of protectedLoaders) {
      expect(existsSync(resolve(root, path)), path).toBe(true);
      expect(existsSync(resolve(root, dirname(path), "page.tsx")), `${path}:page`).toBe(true);
      let source = read(path);
      const sharedLoader = /export \{ default \} from ["']([^"']+)["']/.exec(source);
      if (sharedLoader) source = read(join(dirname(path), sharedLoader[1] + ".tsx"));
      expect(source, path).not.toMatch(/\bRouteLoading\b|\bPageSkeleton\b|route-registry/);
      expect(source, path).toMatch(/PageState|EntityDetailRouteLoading/);
      expect(source, path).toMatch(/Skeleton|EntityDetailRouteLoading/);
      expect(source, path).not.toMatch(/\bfixed\b|\binset-0\b|z-\d+/);
    }
  });

  it("answers 404 for an unknown record or list before the page streams its own loading state", () => {
    for (const { page, fallback, loader } of inPageLoadingPages) {
      const source = read(join(protectedRoot, page));
      const beforeSuspense = source.slice(0, source.indexOf("<Suspense"));
      expect(source, page).toContain("<Suspense");
      expect(source, page).toContain(`fallback={`);
      expect(source, page).toContain(`<${fallback}`);
      expect(beforeSuspense, page).toMatch(/\bnotFound\(\)/);
      expect(existsSync(resolve(root, loader)), loader).toBe(true);
      expect(read(loader), loader).toMatch(/PageState|EntityDetailRouteLoading|Skeleton/);
      let segment = dirname(join(protectedRoot, page));
      while (segment.startsWith("app")) {
        const routeLoader = join(segment, "loading.tsx");
        expect(existsSync(resolve(root, routeLoader)), `${routeLoader} sits above ${page}`).toBe(false);
        if (segment === "app") break;
        segment = dirname(segment);
      }
    }
  });

  it("answers every other address of a workspace with a real 404 inside the app", () => {
    const source = read(join(protectedRoot, missingPage));
    expect(source).toMatch(/await requireAccess\(\);\s+notFound\(\);/);
    expect(existsSync(resolve(root, protectedRoot, dirname(missingPage), "loading.tsx"))).toBe(false);
  });

  it("lets redirect-only entry pages answer with a real redirect", () => {
    for (const page of redirectOnlyPages) {
      const source = read(join(protectedRoot, page));
      expect(source, page).toMatch(/\bredirect\(/);
      expect(source, page).not.toMatch(/return\s*\(?\s*</);
      expect(existsSync(resolve(root, protectedRoot, dirname(page), "loading.tsx")), `${page}:loading`).toBe(false);
    }
  });

  it("keeps resource and drawer state ownership exhaustive", () => {
    for (const [path, switchExpression] of exhaustiveResourceOwners) {
      const source = read(path);
      expect(source, path).toContain(switchExpression);
      expect(source, path).toContain("const exhaustive: never");
    }
  });

  it("gives every protected page view an exhaustive page-state switch, the operator lists one together", () => {
    const pageViews = filesUnder(protectedRoot).filter((path) => path.endsWith("-page-view.tsx"));
    const missing = pageViews
      .filter((path) => !PAGE_VIEW_SWITCH_EXCEPTIONS.has(path))
      .filter((path) => {
        const source = read(pageStateOwner(path));
        return !source.includes("switch (pageState") || !source.includes("const exhaustive: never = pageState");
      });
    const stale = [...PAGE_VIEW_SWITCH_EXCEPTIONS.keys()].filter(
      (path) => !pageViews.includes(path) || read(path).includes("const exhaustive: never = pageState"),
    );

    expect(pageViews.length).toBeGreaterThan(10);
    expect(missing, "Render one exhaustive switch over pageState in the page view").toEqual([]);
    expect(stale, "The exception list only shrinks: remove views that now own the switch or are gone").toEqual([]);
  });

  it("keeps each collection page's five-state switch visible and exhaustive", () => {
    for (const path of collectionViews) {
      const source = read(path);
      expect(source, path).toContain("switch (pageState)");
      for (const state of ["error", "loading", "filtered-empty", "true-empty", "content"]) {
        expect(source, `${path}:${state}`).toContain(`case "${state}"`);
      }
      expect(source, path).toContain("const exhaustive: never = pageState");
    }
  });

  it("removes the central route, skeleton-spec, and collection adapters", () => {
    for (const path of [
      "components/data-view/data-view-container.tsx",
      "components/page-state/page-skeleton.tsx",
      "components/page-state/route-loading.tsx",
      "components/page-state/route-registry.ts",
    ]) expect(existsSync(resolve(root, path)), path).toBe(false);

    const productionFiles = ["app", "components", "core", "features"]
      .flatMap(filesUnder)
      .filter((path) => path.endsWith(".ts") || path.endsWith(".tsx"))
      .filter((path) => !path.includes("/__tests__/") && !path.endsWith(".test.ts") && !path.endsWith(".test.tsx"));
    const legacyPattern =
      /\bDataViewContainer\b|\bPageSkeletonSpec\b|\bPageSkeleton\b|\bRouteLoading\b|\bPROTECTED_ROUTE_REGISTRY\b|\bgetProtectedRouteSpec\b/;
    for (const path of productionFiles) expect(read(path), path).not.toMatch(legacyPattern);
    expect(read("components/page-state/page-state.tsx")).not.toMatch(/\bskeleton[?:=]/);
    expect(read("core/base/base-data-view.store.ts")).not.toContain("refreshError");
  });

  it("keeps skeleton composition server-compatible and side-effect free", () => {
    for (const path of pureSkeletons) {
      const source = read(path);
      expect(source, path).not.toContain('"use client"');
      expect(source, path).not.toMatch(/use(State|Effect|LayoutEffect|Reducer)|useRootStore|window\.|fetch\(|setTimeout|setInterval/);
      expect(source, path).toContain("data-page-skeleton-loading");
      expect(source, path).toContain("data-page-skeleton-empty");
    }

    for (const path of featureSkeletons) {
      const source = read(path);
      expect(source, path).not.toContain('"use client"');
      expect(source, path).not.toMatch(/use(State|Effect|LayoutEffect|Reducer)|useRootStore|window\.|fetch\(|setTimeout|setInterval/);
    }
  });

  it("does not start connected-account work behind locked surfaces", () => {
    expect(read("app/[locale]/(protected)/w/[workspace]/settings/(account)/components/connected-accounts-section.tsx")).toContain(
      "if (locked) return;",
    );
    expect(read("app/[locale]/(protected)/w/[workspace]/inbox/components/inbox-list.tsx")).toContain("if (locked) return;");
  });

  it("keeps the neutral public and internal-test loaders generic", () => {
    for (const path of [
      "app/[locale]/(public)/auth/loading.tsx",
      "app/[locale]/(public)/notification-emails/loading.tsx",
      "app/[locale]/(protected)/w/[workspace]/test/loading.tsx",
    ]) {
      const source = read(path);
      expect(source, path).toContain("GenericPageLoading");
      expect(source, path).not.toMatch(/PageState|PageSkeleton|RouteLoading|<main|\bfixed\b/);
    }
  });

  it("keeps loading boundaries out of every segment whose status code has to survive", () => {
    // A loader puts a Suspense boundary above everything below it. React commits 200 with the shell
    // before that subtree runs, so notFound() renders a 404 card inside a 200 and permanentRedirect()
    // degrades to a meta refresh. Two surfaces cannot afford that. Marketing and docs pages are
    // indexed, and a crawler reads either as a live page, so nothing above (static) may carry a
    // loader. A layout that calls notFound() is an authorization boundary, and a denied viewer must
    // get the same 404 as a route that does not exist, so nothing above such a layout may carry one
    // either. That is why the (protected) group has no catch-all loader: its only pages without a
    // direct loader are the internal test routes, which hold one of their own.
    expect(existsSync(resolve(root, "app/[locale]/loading.tsx")), "app/[locale]/loading.tsx").toBe(false);
    const staticLoaders = filesUnder("app/[locale]/(static)").filter((path) => path.endsWith("loading.tsx"));
    expect(staticLoaders, "loading.tsx under (static)").toEqual([]);

    // An unknown or disabled form, shared link or booking token answers 404, so no loader may sit above those pages.
    for (const page of [
      "app/[locale]/(visitor)/f/[token]/page.tsx",
      "app/[locale]/(public)/p/[token]/page.tsx",
      "app/[locale]/(visitor)/book/[token]/page.tsx",
      "app/[locale]/(visitor)/book/manage/[token]/page.tsx",
    ]) {
      expect(read(page), page).toMatch(/\bnotFound\(\)/);
      let segment = dirname(page);
      while (segment.startsWith("app")) {
        const loader = join(segment, "loading.tsx");
        expect(existsSync(resolve(root, loader)), `${loader} sits above ${page}`).toBe(false);
        if (segment === "app") break;
        segment = dirname(segment);
      }
    }

    const guardedLayouts = filesUnder("app")
      .filter((path) => path.endsWith("/layout.tsx"))
      .filter((path) => /\bnotFound\(\)/.test(read(path)));
    expect(guardedLayouts.length).toBeGreaterThan(0);
    for (const layout of guardedLayouts) {
      let segment = dirname(dirname(layout));
      while (segment.startsWith("app")) {
        const loader = join(segment, "loading.tsx");
        expect(existsSync(resolve(root, loader)), `${loader} sits above ${layout}`).toBe(false);
        if (segment === "app") break;
        segment = dirname(segment);
      }
    }
  });

  it("keeps loading motion shape-only and disabled for reduced motion", () => {
    const styles = read("styles/globals.css");
    expect(styles).toContain("[data-page-skeleton-loading] [data-skeleton-motion]");
    expect(styles).toContain("[data-page-skeleton-loading] [data-skeleton-breathe]");
    expect(styles).toContain("[data-page-skeleton-empty]");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("animation: none");
  });
});
