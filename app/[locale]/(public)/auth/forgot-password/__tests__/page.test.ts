import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isConfigured: vi.fn(),
  requireUnauthenticated: vi.fn(),
  resolveOnboardingIntent: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn().mockResolvedValue("en") }));
vi.mock("@/core/di", () => ({ getEmailService: () => ({ isConfigured: mocks.isConfigured }) }));
vi.mock("@/core/fumadocs/metadata", () => ({ generateMetadataFromMeta: vi.fn() }));
vi.mock("@/features/auth/next/require", () => ({ requireUnauthenticated: mocks.requireUnauthenticated }));
vi.mock("@/features/auth/next/resolve-account-state", () => ({ resolveRequestAccountState: vi.fn() }));
vi.mock("@/features/company/next/onboarding-intent", () => ({
  resolveOnboardingIntent: mocks.resolveOnboardingIntent,
}));
vi.mock("@/components/shared/centered-card-page", () => ({ CenteredCardPage: "centered-card-page" }));
vi.mock("../forgot-password-form", () => ({ ForgotPasswordForm: "forgot-password-form" }));

import ForgotPasswordPage from "../page";

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveOnboardingIntent.mockResolvedValue({ source: "absent", status: "absent" });
  });

  it.each([true, false])("tells the form whether this server can send the link: %s", async (configured) => {
    mocks.isConfigured.mockReturnValue(configured);

    const page = await ForgotPasswordPage({ searchParams: Promise.resolve({}) });

    expect(page.props.children.props).toEqual({ emailConfigured: configured });
  });

  it("sends signed-in people on, but not somebody whose link from the password mail has expired", async () => {
    await ForgotPasswordPage({ searchParams: Promise.resolve({ info: "RESET_LINK_INVALID" }) });
    expect(mocks.requireUnauthenticated).not.toHaveBeenCalled();

    await ForgotPasswordPage({ searchParams: Promise.resolve({}) });
    expect(mocks.requireUnauthenticated).toHaveBeenCalledOnce();
  });
});
