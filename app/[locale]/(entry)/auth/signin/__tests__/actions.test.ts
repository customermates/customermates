import { describe, expect, it, vi } from "vitest";

const providers = vi.hoisted(() => ({ google: false, microsoft: false }));
const writesCodesToTheLog = vi.hoisted(() => vi.fn(() => false));

vi.mock("@/core/di", () => ({ getAuthService: () => ({ writesCodesToTheLog }) }));
vi.mock("@/features/auth/better-auth", () => ({ enabledSocialProviders: providers }));
vi.mock("../sign-in-entry", () => ({
  resolveSignInEntry: () => Promise.resolve({ callbackURL: "/en/dashboard" }),
  searchParamsOf: () => ({}),
}));

import { resolveSignInEntryAction } from "../actions";

describe("sign-in entry action", () => {
  it("answers with the social providers the server has when asked, not the ones the prerender saw", async () => {
    expect((await resolveSignInEntryAction("")).socialProviders).toEqual({ google: false, microsoft: false });

    providers.google = true;
    providers.microsoft = true;

    expect(await resolveSignInEntryAction("?callbackURL=%2Fen%2Fdashboard")).toEqual({
      callbackURL: "/en/dashboard",
      sendsEmail: true,
      socialProviders: { google: true, microsoft: true },
    });
  });

  it("says when the server sends no mail, so that nobody is offered a link", async () => {
    writesCodesToTheLog.mockReturnValueOnce(true);

    expect((await resolveSignInEntryAction("")).sendsEmail).toBe(false);
  });
});
