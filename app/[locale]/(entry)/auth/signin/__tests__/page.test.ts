import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { APP_MODE: "demo", BASE_URL: "https://demo.example.com" },
  contentMetadata: { title: "Sign in" },
}));

vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
  setRequestLocale: vi.fn(),
}));
vi.mock("@/core/fumadocs/metadata", () => ({ generateMetadataFromMeta: () => mocks.contentMetadata }));
vi.mock("@/features/auth/better-auth", () => ({ enabledSocialProviders: [] }));
vi.mock("@/components/shared/centered-card-page", () => ({ CenteredCardPage: () => null }));
vi.mock("../sign-in-entry-form", () => ({ SignInEntryForm: () => null }));

import { generateMetadata } from "../page";

import { ogImagePath } from "@/core/seo/og-image-url";

const metadata = () => generateMetadata({ params: Promise.resolve({ locale: "en" }) });

describe("title of the sign-in page", () => {
  beforeEach(() => {
    mocks.env.APP_MODE = "demo";
  });

  it("introduces the demo, because a link preview without cookies ends on this page", async () => {
    const { openGraph } = await metadata();

    expect(openGraph).toMatchObject({
      title: "DemoSignup.metaTitle",
      description: "DemoSignup.note",
      images: [{ url: ogImagePath("") }],
    });
  });

  it("stays the page's own title everywhere else", async () => {
    for (const mode of ["cloud", "self-hosted"]) {
      mocks.env.APP_MODE = mode;
      expect(await metadata()).toBe(mocks.contentMetadata);
    }
  });
});
