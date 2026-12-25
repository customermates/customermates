import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  APP_MODE: "cloud" as "cloud" | "self-hosted" | "demo",
  BASE_URL: "http://localhost:4000",
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/app/root-document", () => ({ RootDocument: () => null }));
vi.mock("@/app/components/acquisition/public-ad-attribution-consent", () => ({
  PublicAdAttributionConsent: () => null,
}));

import { ROUTING_LOCALES } from "@/i18n/locale-registry";
import { walkFiles } from "@/tests/conventions/walk";

import { generateStaticParams } from "../layout";

const LOCALE_ROOT = resolve(__dirname, "..");
const RENDERED_ON_EVERY_REQUEST = /^export const dynamic = "force-dynamic";$/m;
const READS_THE_REQUEST = /\bsearchParams\b|from "next\/headers"|from "@\/features\/[^"]+\/next\//;

const sourceOf = (file: string) => readFileSync(file, "utf8");

function layoutsAbove(page: string): string[] {
  const layouts: string[] = [];
  for (let folder = dirname(page); folder !== LOCALE_ROOT; folder = dirname(folder))
    layouts.push(join(folder, "layout.tsx"));
  return layouts.filter((layout) => existsSync(layout));
}

describe("locale pages rendered at build time", () => {
  beforeEach(() => {
    mockEnv.APP_MODE = "cloud";
  });

  it("prerenders every locale for cloud builds", () => {
    expect(generateStaticParams()).toEqual(ROUTING_LOCALES.map((locale) => ({ locale })));
  });

  it("leaves public pages to the first request on self-hosted builds, where BASE_URL is only known at runtime", () => {
    mockEnv.APP_MODE = "self-hosted";

    expect(generateStaticParams()).toEqual([]);
  });

  it("leaves public pages to the first request on the demo, whose nightly build would otherwise exceed the build limit", () => {
    mockEnv.APP_MODE = "demo";

    expect(generateStaticParams()).toEqual([]);
  });

  it.each(["(public)", "(protected)"])(
    "renders the %s pages on every request, which self-hosted builds no longer prerender",
    (group) => {
      expect(sourceOf(join(LOCALE_ROOT, group, "layout.tsx"))).toMatch(RENDERED_ON_EVERY_REQUEST);
    },
  );

  it("renders every other page that reads the request on every request too", () => {
    const readers = walkFiles(LOCALE_ROOT, (path) => path.endsWith("/page.tsx")).filter(
      (page) =>
        READS_THE_REQUEST.test(sourceOf(page)) &&
        !layoutsAbove(page).some((layout) => RENDERED_ON_EVERY_REQUEST.test(sourceOf(layout))),
    );
    const silent = readers.filter((page) => !RENDERED_ON_EVERY_REQUEST.test(sourceOf(page)));

    expect(readers.length).toBeGreaterThan(0);
    expect(
      silent.map((page) => relative(LOCALE_ROOT, page)),
      'say `export const dynamic = "force-dynamic";` in these pages: a self-hosted build prerenders nothing, so Next does not see there that a page reads the request, takes it for one to store and answers every visit with 500',
    ).toEqual([]);
  });
});
