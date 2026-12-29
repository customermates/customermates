import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  redirect: vi.fn(),
  refresh: vi.fn(),
  requestWorkspaceSlug: vi.fn(),
}));

vi.mock("next/cache", () => ({ refresh: mocks.refresh }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/core/di", () => ({ getAcceptLegalDocumentsInteractor: () => ({ invoke: mocks.invoke }) }));
vi.mock("@/features/auth/next/app-redirect", () => ({
  appRedirectHref: (path: string) => Promise.resolve(`/en/w/bergmann${path}`),
  requestWorkspaceSlug: mocks.requestWorkspaceSlug,
}));

import { WorkspaceChangedError } from "@/core/errors/workspace-changed-error";
import { acceptLegalDocumentsAction } from "../actions";

const data = { agreeToLegalDocuments: true } as const;

describe("acceptLegalDocumentsAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoke.mockResolvedValue({ ok: true, data });
  });

  it("records nothing when the address names no workspace", async () => {
    mocks.requestWorkspaceSlug.mockResolvedValue(null);

    await expect(acceptLegalDocumentsAction(data)).rejects.toBeInstanceOf(WorkspaceChangedError);

    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("accepts for the workspace in the address and stays in it", async () => {
    mocks.requestWorkspaceSlug.mockResolvedValue("bergmann");

    await acceptLegalDocumentsAction(data);

    expect(mocks.invoke).toHaveBeenCalledWith(data);
    expect(mocks.redirect).toHaveBeenCalledWith("/en/w/bergmann/dashboard");
  });
});
