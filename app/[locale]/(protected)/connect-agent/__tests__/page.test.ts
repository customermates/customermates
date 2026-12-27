import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAccess: vi.fn(),
  resolveRequestAccountState: vi.fn(),
  listWorkspaces: vi.fn(),
  ownListImport: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/env", () => ({ env: { BASE_URL: "https://customermates.com/" } }));
vi.mock("@/core/di", () => ({
  getGetOwnListImportInteractor: () => ({ invoke: mocks.ownListImport }),
  getListMyWorkspacesInteractor: () => ({ invoke: mocks.listWorkspaces }),
}));
vi.mock("@/features/auth/next/require", () => ({ requireAccess: mocks.requireAccess }));
vi.mock("@/features/auth/next/resolve-account-state", () => ({
  resolveRequestAccountState: mocks.resolveRequestAccountState,
}));
vi.mock("@/components/shared/centered-card-page", () => ({ CenteredCardPage: "centered-card-page" }));
vi.mock("../connect-agent-card", () => ({ ConnectAgentCard: "connect-agent-card" }));

import ConnectAgentPage from "../page";

const IMPORT = "/records/70000000-0000-4000-8000-000000000006?import=true";

async function card() {
  const page = await ConnectAgentPage({ params: Promise.resolve({ locale: "en" }) });
  return page.props.children.props;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveRequestAccountState.mockResolvedValue({ state: "allowed", sessionUser: { email: "anna@example.com" } });
  mocks.listWorkspaces.mockResolvedValue({
    ok: true,
    data: [
      { slug: "other", isCurrent: false },
      { slug: "studio", isCurrent: true },
    ],
  });
  mocks.ownListImport.mockResolvedValue({ ok: true, data: null });
});

describe("ConnectAgentPage", () => {
  it.each([
    ["unauthenticated", null],
    ["unregistered", { email: "new@example.com" }],
  ])("opens for somebody without a workspace (%s)", async (state, sessionUser) => {
    mocks.resolveRequestAccountState.mockResolvedValue({ state, sessionUser });
    mocks.listWorkspaces.mockResolvedValue({ ok: true, data: [] });

    expect(await card()).toMatchObject({ email: sessionUser?.email, workspaceCount: 0 });
    expect(mocks.requireAccess).not.toHaveBeenCalled();
    expect(mocks.ownListImport).not.toHaveBeenCalled();
  });

  it.each(["pending", "inactive", "overdueVerification", "legal", "onboarding", "subscription"])(
    "keeps the guard for the account state %s",
    async (state) => {
      mocks.resolveRequestAccountState.mockResolvedValue({ state, sessionUser: { email: "anna@example.com" } });
      mocks.requireAccess.mockRejectedValue(new Error("REDIRECT"));

      await expect(card()).rejects.toThrow("REDIRECT");
      expect(mocks.listWorkspaces).not.toHaveBeenCalled();
      mocks.requireAccess.mockReset();
    },
  );

  it("leads into the import while an own list was chosen and is not there yet, otherwise to the dashboard", async () => {
    expect((await card()).appHref).toBe("/en/dashboard");

    mocks.ownListImport.mockResolvedValue({ ok: true, data: IMPORT });
    expect((await card()).appHref).toBe(`/en/w/studio${IMPORT}`);
  });
});
