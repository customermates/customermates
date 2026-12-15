import type { NextConfig } from "next";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: { APP_MODE: "cloud", AUTH_ALLOWED_HOSTS: ["app.customermates.com"], BASE_URL: "https://app.customermates.com" },
}));
vi.mock("workflow/next", () => ({ withWorkflow: (config: NextConfig) => () => config }));
vi.mock("fumadocs-mdx/next", () => ({ createMDX: () => (config: NextConfig) => config }));
vi.mock("next-intl/plugin", () => ({ default: () => (config: NextConfig) => config }));

import configure from "@/next.config";
import {
  IMAGE_SOURCE_REPORT_ONLY_POLICY,
  IMAGE_SOURCE_REPORT_PATH,
  IMAGE_SOURCE_REPORTING_ENDPOINTS,
} from "@/core/config/image-source-report";

type HeaderRule = { source: string; headers: Array<{ key: string; value: string }> };

const GENERIC_SOURCE = "/:path((?!api/(?:w/[^/]+/)?(?:v1/files/[^/]+/content|messaging/attachments/[^/]+/[^/]+)$).*)";

async function headerRules(): Promise<HeaderRule[]> {
  const config = await configure("phase-test", { defaultConfig: {} });
  return (await config.headers?.()) as HeaderRule[];
}

function values(rule: HeaderRule | undefined, key: string) {
  return (rule?.headers ?? []).filter((header) => header.key.toLowerCase() === key.toLowerCase()).map((h) => h.value);
}

beforeAll(() => vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER", "off"));
afterAll(() => vi.unstubAllEnvs());

describe("image source report-only policy", () => {
  it("adds a report-only image policy and its reporting endpoint to every page next to the enforcing policy", async () => {
    const generic = (await headerRules()).find((rule) => rule.source === GENERIC_SOURCE);

    expect(values(generic, "Content-Security-Policy")).toEqual(["frame-ancestors 'self'"]);
    expect(values(generic, "Content-Security-Policy-Report-Only")).toEqual([
      "img-src 'self' data: blob:; report-uri /api/csp-report; report-to csp",
    ]);
    expect(values(generic, "Reporting-Endpoints")).toEqual(['csp="/api/csp-report"']);
    expect(IMAGE_SOURCE_REPORT_ONLY_POLICY).toContain(`report-uri ${IMAGE_SOURCE_REPORT_PATH}`);
    expect(IMAGE_SOURCE_REPORTING_ENDPOINTS).toBe(`csp="${IMAGE_SOURCE_REPORT_PATH}"`);
  });

  it("only reports and never restricts images through an enforcing policy", async () => {
    const rules = await headerRules();
    const enforcing = rules.flatMap((rule) => values(rule, "Content-Security-Policy"));
    const reportOnly = rules.flatMap((rule) => values(rule, "Content-Security-Policy-Report-Only"));

    expect(enforcing.length).toBeGreaterThan(0);
    expect(enforcing.every((policy) => !/img-src|default-src/u.test(policy))).toBe(true);
    expect(reportOnly).toHaveLength(1);
    expect(
      reportOnly[0]
        .split(";")
        .map((directive) => directive.trim().split(" ")[0])
        .toSorted(),
    ).toEqual(["img-src", "report-to", "report-uri"]);
  });

  it("sets the report-only policy once, on the page rule that leaves raw file and attachment responses out", async () => {
    const rules = await headerRules();
    const others = rules.filter((rule) => rule.source !== GENERIC_SOURCE);
    const pages = new RegExp(`^${GENERIC_SOURCE.slice("/:path(".length, -1)}$`, "u");

    expect(others.flatMap((rule) => values(rule, "Content-Security-Policy-Report-Only"))).toEqual([]);
    expect(others.flatMap((rule) => values(rule, "Reporting-Endpoints"))).toEqual([]);
    expect(pages.test("en/w/acme/inbox")).toBe(true);
    expect(pages.test("en/f/form-token")).toBe(true);
    expect(pages.test("api/v1/files/file-id/content")).toBe(false);
    expect(pages.test("api/messaging/attachments/message-id/file.png")).toBe(false);
  });
});
