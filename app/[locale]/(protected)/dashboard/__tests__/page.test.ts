import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  requireAccess: vi.fn(),
  resolveRequestAccountState: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn().mockResolvedValue("en") }));
vi.mock("@/env", () => ({ env: { APP_MODE: "cloud" } }));
vi.mock("@/features/auth/next/require", () => ({ requireAccess: mocks.requireAccess }));
vi.mock("@/features/auth/next/resolve-account-state", () => ({
  resolveRequestAccountState: mocks.resolveRequestAccountState,
}));

import WorkspaceEntryPage from "../page";

function open(searchParams: Record<string, string>) {
  return WorkspaceEntryPage({ searchParams: Promise.resolve(searchParams) });
}

describe("WorkspaceEntryPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAccess.mockResolvedValue(undefined);
    mocks.resolveRequestAccountState.mockResolvedValue({ user: { company: { slug: "studio" } } });
  });

  it("opens the asked page in the workspace and keeps the other parameters", async () => {
    await expect(open({ open: "/settings/billing", from: "mail" })).rejects.toThrow(
      "REDIRECT:/en/w/studio/settings/billing?from=mail",
    );
    expect(mocks.requireAccess).toHaveBeenCalledOnce();
  });

  it("stops at the account state of the workspace for its own pages", async () => {
    mocks.requireAccess.mockRejectedValue(new Error("REDIRECT:/en/w/studio/subscription-expired"));

    await expect(open({ open: "/records" })).rejects.toThrow("REDIRECT:/en/w/studio/subscription-expired");
    await expect(open({})).rejects.toThrow("REDIRECT:/en/w/studio/subscription-expired");
  });

  it.each(["/operator", "/operator/users"])("leaves the guard of %s to the operator console", async (path) => {
    mocks.requireAccess.mockRejectedValue(new Error("REDIRECT:/en/w/studio/subscription-expired"));

    await expect(open({ open: path })).rejects.toThrow(`REDIRECT:/en/w/studio${path}`);
    expect(mocks.requireAccess).not.toHaveBeenCalled();
  });

  it("sends somebody without a workspace to the onboarding", async () => {
    mocks.resolveRequestAccountState.mockResolvedValue({ user: null });

    await expect(open({ open: "/operator" })).rejects.toThrow("REDIRECT:/en/onboarding");
  });
});
