import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headers: vi.fn(),
  resolveRequestAccountState: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn().mockResolvedValue("en") }));
vi.mock("../resolve-account-state", () => ({ resolveRequestAccountState: mocks.resolveRequestAccountState }));

import { appRedirectHref } from "../app-redirect";

import { WORKSPACE_HEADER } from "@/core/navigation/workspace-paths";

describe("appRedirectHref", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.headers.mockResolvedValue(new Headers());
    mocks.resolveRequestAccountState.mockResolvedValue({ user: { company: { slug: "opened-last" } } });
  });

  it("stays in the workspace of the address, also for the start page", async () => {
    mocks.headers.mockResolvedValue(new Headers({ [WORKSPACE_HEADER]: "studio" }));

    await expect(appRedirectHref("/onboarding/wizard")).resolves.toBe("/en/w/studio/onboarding/wizard");
    await expect(appRedirectHref("/")).resolves.toBe("/en/w/studio/dashboard");
    expect(mocks.resolveRequestAccountState).not.toHaveBeenCalled();
  });

  it("uses the workspace opened last when the address names none", async () => {
    await expect(appRedirectHref("/records", "de")).resolves.toBe("/de/w/opened-last/records");
  });

  it("keeps the start page and public pages without a workspace", async () => {
    await expect(appRedirectHref("/")).resolves.toBe("/en");
    await expect(appRedirectHref("/auth/signin")).resolves.toBe("/en/auth/signin");
  });
});
