import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import { MOCK_ENV_MODULE } from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser({ onboardingWizardCompletedAt: null });

vi.mock("@/env", () => MOCK_ENV_MODULE);

import { DemoModeError } from "@/core/errors/app-errors";
import { ACCOUNT_STATES, accountStateRedirect } from "@/features/auth/account-state";
import { CompleteOnboardingWizardInteractor } from "../complete-onboarding-wizard.interactor";

describe("CompleteOnboardingWizardInteractor", () => {
  let repo: { markOnboardingWizardCompleted: ReturnType<typeof vi.fn> };
  let routeGuardService: { resolveAccountState: ReturnType<typeof vi.fn> };
  const ownListImport = { path: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    ownListImport.path.mockResolvedValue(null);
    (MOCK_ENV_MODULE.env as { APP_MODE: "cloud" | "demo" | "self-hosted" }).APP_MODE = "self-hosted";
    repo = {
      markOnboardingWizardCompleted: vi.fn().mockResolvedValue(undefined),
    };
    routeGuardService = {
      resolveAccountState: vi.fn().mockResolvedValue({ state: "onboarding", user: mockUser }),
    };
  });

  function createInteractor() {
    return new CompleteOnboardingWizardInteractor(repo as never, routeGuardService as never, ownListImport);
  }

  it("opens the import of the owner's list in the workspace once the onboarding is done", async () => {
    ownListImport.path.mockResolvedValue("/records/contacts?import=true");
    routeGuardService.resolveAccountState.mockResolvedValue({
      state: "onboarding",
      user: { ...mockUser, company: { slug: "studio" } },
    });

    await expect(createInteractor().invoke()).resolves.toEqual({
      ok: true,
      data: { redirectTo: "/w/studio/records/contacts?import=true" },
    });
    expect(repo.markOnboardingWizardCompleted).toHaveBeenCalledOnce();
  });

  it("completes onboarding for the canonical onboarding state and opens the dashboard of the workspace", async () => {
    routeGuardService.resolveAccountState.mockResolvedValue({
      state: "onboarding",
      user: { ...mockUser, company: { slug: "studio" } },
    });

    await expect(createInteractor().invoke()).resolves.toEqual({
      ok: true,
      data: { redirectTo: "/w/studio/dashboard" },
    });

    expect(routeGuardService.resolveAccountState).toHaveBeenCalledOnce();
    expect(repo.markOnboardingWizardCompleted).toHaveBeenCalledWith({
      userId: mockUser.id,
    });
  });

  it.each(ACCOUNT_STATES.filter((state) => state !== "onboarding"))(
    "redirects the %s state without mutating onboarding",
    async (state) => {
      routeGuardService.resolveAccountState.mockResolvedValue({ state, user: mockUser });

      await expect(createInteractor().invoke()).resolves.toEqual({ redirect: accountStateRedirect(state) ?? "/" });
      expect(repo.markOnboardingWizardCompleted).not.toHaveBeenCalled();
    },
  );

  it("fails closed when onboarding resolves without a user", async () => {
    routeGuardService.resolveAccountState.mockResolvedValue({ state: "onboarding", user: null });

    await expect(createInteractor().invoke()).resolves.toEqual({ redirect: "/auth/signin" });
    expect(repo.markOnboardingWizardCompleted).not.toHaveBeenCalled();
  });

  it("preserves the existing demo-mode write restriction", () => {
    (MOCK_ENV_MODULE.env as { APP_MODE: "cloud" | "demo" | "self-hosted" }).APP_MODE = "demo";

    expect(() => createInteractor().invoke()).toThrow(DemoModeError);
    expect(routeGuardService.resolveAccountState).not.toHaveBeenCalled();
    expect(repo.markOnboardingWizardCompleted).not.toHaveBeenCalled();
  });
});
