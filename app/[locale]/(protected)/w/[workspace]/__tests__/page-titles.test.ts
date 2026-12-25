import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prefetch: false,
  requireAccess: vi.fn(),
  readHeading: vi.fn(),
  readModel: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers(mocks.prefetch ? { "next-router-prefetch": "1" } : {})),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock("@/features/auth/next/app-redirect", () => ({ appRedirectHref: vi.fn() }));
vi.mock("@/features/auth/next/require", () => ({ requireAccess: mocks.requireAccess }));
vi.mock("@/features/p13n/next/get-optional-p13n", () => ({ getOptionalP13n: vi.fn() }));
vi.mock("@/core/data-view/next/read-surface-params", () => ({ readSurfaceParams: vi.fn() }));
vi.mock("@/core/di", () => ({
  getGetRecordHeadingInteractor: () => ({ invoke: mocks.readHeading }),
  getGetRecordModelInteractor: () => ({ invoke: mocks.readModel }),
}));
vi.mock("@/app/components/upsell/plan-limit-notice", () => ({ PlanLimitNotice: () => null }));
vi.mock("@/components/shared/page-container", () => ({ PageContainer: () => null }));
vi.mock("@/components/entity-detail/entity-detail-route-loading", () => ({ EntityDetailRouteLoading: () => null }));
vi.mock("@/components/records/record-access-denied", () => ({ RecordAccessDeniedPage: () => null }));
vi.mock("../records/[typeId]/components/record-detail-page", () => ({ RecordDetailPage: () => null }));
vi.mock("../records/[typeId]/components/records-page-view", () => ({ RecordsPageView: () => null }));
vi.mock("../records/[typeId]/components/record-list-trash-view", () => ({ RecordListTrashView: () => null }));
vi.mock("../records/[typeId]/components/records-route-loading", () => ({ RecordsRouteLoading: () => null }));

import { pageTitle } from "@/core/navigation/next/page-title";
import { createZodError } from "@/core/validation/validation.utils";
import { walkFiles } from "@/tests/conventions/walk";

import { generateMetadata as listMetadata } from "../records/[typeId]/page";
import { generateMetadata as recordMetadata } from "../records/[typeId]/[recordId]/page";

const TYPE_ID = "17000000-0000-4000-8000-000000000001";
const RECORD_ID = "17000000-0000-4000-8000-000000000002";
const PAGES_WITHOUT_OWN_TITLE = [
  "onboarding/wizard/page.tsx",
  "settings/(workspace)/billing/page.tsx",
  "subscription-expired/page.tsx",
  "test/overlays/page.tsx",
];

const recordTitle = () => recordMetadata({ params: Promise.resolve({ typeId: TYPE_ID, recordId: RECORD_ID }) });
const listTitle = () => listMetadata({ params: Promise.resolve({ typeId: TYPE_ID }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prefetch = false;
  mocks.readHeading.mockResolvedValue({
    ok: true,
    data: {
      title: { state: "value", value: { kind: "text", value: "Northwind" } },
      label: "Company",
      pluralLabel: "Companies",
    },
  });
  mocks.readModel.mockResolvedValue({ ok: true, data: { types: [{ id: TYPE_ID, pluralLabel: "Companies" }] } });
});

describe("the title of the browser tab", () => {
  it("is set by every page a person can stay on", () => {
    const root = join(__dirname, "..");
    const untitled = walkFiles(root, (file) => file.endsWith("/page.tsx"))
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        const onlyRedirects = !source.includes("return") && source.includes("redirect(");
        return !onlyRedirects && !source.includes("generateMetadata");
      })
      .map((file) => relative(root, file));

    expect(untitled.sort()).toEqual(PAGES_WITHOUT_OWN_TITLE);
  });

  it("is the name of the page in the language of the app", async () => {
    expect(await pageTitle("NavigationBar.dashboard")()).toEqual({ title: "NavigationBar.dashboard" });
  });

  it("names the open list", async () => {
    expect(await listTitle()).toEqual({ title: "Companies" });
  });

  it("names the open record and its list", async () => {
    expect(await recordTitle()).toEqual({ title: "Northwind · Companies" });
  });

  it("says no name when the record cannot be read", async () => {
    mocks.readHeading.mockResolvedValue({ ok: false, error: createZodError("recordNotFound") });

    expect(await recordTitle()).toEqual({ title: "RecordModel.records" });
  });

  it("asks for nothing while a link is only loaded ahead", async () => {
    mocks.prefetch = true;

    expect(await recordTitle()).toEqual({ title: "RecordModel.records" });
    expect(await listTitle()).toEqual({ title: "RecordModel.records" });
    expect(mocks.readHeading).not.toHaveBeenCalled();
    expect(mocks.readModel).not.toHaveBeenCalled();
  });
});
