import type { Root } from "react-dom/client";
import type { MarketingAccount } from "@/features/auth/account-state";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ readAccountState: vi.fn(), report: vi.fn() }));

vi.mock("@/app/[locale]/actions", () => ({ readMarketingAccountAction: mocks.readAccountState }));
vi.mock("@/core/errors/report-application-error", () => ({ reportApplicationError: mocks.report }));

import { useMarketingAccountState } from "../use-marketing-account-state";

import { SESSION_HINT_COOKIE_NAME } from "@/features/auth/session-hint";

const PROFILE = { avatarUrl: null, email: "anna@example.com", name: "Anna Müller" };

type Snapshot = ReturnType<typeof useMarketingAccountState>;

let root: Root;
let container: HTMLDivElement;
let latest: Snapshot | null = null;

function Probe({ known, enabled, pathname }: { known?: MarketingAccount; enabled: boolean; pathname: string }) {
  latest = useMarketingAccountState(known, enabled, pathname);
  return null;
}

async function render(props: { known?: MarketingAccount; enabled?: boolean; pathname?: string } = {}) {
  await act(async () => {
    root.render(
      createElement(Probe, { enabled: props.enabled ?? true, known: props.known, pathname: props.pathname ?? "/" }),
    );
    await Promise.resolve();
  });
  return latest as Snapshot;
}

async function comeBack() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
  });
}

function clearCookies() {
  for (const entry of document.cookie.split(";")) {
    const name = entry.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
}

beforeEach(() => {
  clearCookies();
  mocks.readAccountState.mockReset();
  mocks.report.mockReset();
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  latest = null;
});

describe("useMarketingAccountState", () => {
  it("treats a browser without the session hint as signed out and never calls the server", async () => {
    expect((await render()).accountState).toBe("unauthenticated");
    expect(mocks.readAccountState).not.toHaveBeenCalled();
  });

  it("asks the server for the account state once the session hint is present", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    mocks.readAccountState.mockResolvedValue({ state: "allowed", profile: PROFILE });

    const snapshot = await render();
    expect(snapshot.accountState).toBe("allowed");
    expect(snapshot.profile).toStrictEqual(PROFILE);
    expect(mocks.readAccountState).toHaveBeenCalledOnce();
  });

  it("skips the lookup where the shell shows no account actions", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;

    expect((await render({ enabled: false })).accountState).toBe("unauthenticated");
    expect(mocks.readAccountState).not.toHaveBeenCalled();
  });

  it("uses a server-resolved account as given and never posts the lookup from that page", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    document.documentElement.setAttribute("data-session-hint", "");

    const snapshot = await render({ known: { state: "pending", profile: PROFILE } });
    expect(snapshot.accountState).toBe("pending");
    expect(snapshot.profile).toStrictEqual(PROFILE);
    expect(mocks.readAccountState).not.toHaveBeenCalled();
    expect(document.documentElement.hasAttribute("data-session-hint")).toBe(false);
  });

  it("drops back to signed out and clears the hint after signing out", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    mocks.readAccountState.mockResolvedValue({ state: "allowed", profile: PROFILE });
    const signedIn = await render();

    document.documentElement.setAttribute("data-session-hint", "");

    act(() => signedIn.markSignedOut());

    expect(latest?.accountState).toBe("unauthenticated");
    expect(latest?.profile).toBeNull();
    expect(document.cookie).not.toContain(`${SESSION_HINT_COOKIE_NAME}=`);
    expect(document.documentElement.hasAttribute("data-session-hint")).toBe(false);
  });

  it("rechecks on navigation, so a sign-out that redirected elsewhere shows the signed-out navbar", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    mocks.readAccountState.mockResolvedValue({ state: "allowed", profile: PROFILE });
    expect((await render({ pathname: "/pricing" })).accountState).toBe("allowed");

    document.cookie = `${SESSION_HINT_COOKIE_NAME}=; Path=/; Max-Age=0`;

    expect((await render({ pathname: "/" })).accountState).toBe("unauthenticated");
    expect(mocks.readAccountState).toHaveBeenCalledOnce();
  });

  it("shows the signed-out navbar to somebody who signed out in another tab and comes back", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    mocks.readAccountState.mockResolvedValue({ state: "allowed", profile: PROFILE });
    expect((await render()).accountState).toBe("allowed");

    document.cookie = `${SESSION_HINT_COOKIE_NAME}=; Path=/; Max-Age=0`;
    await comeBack();

    expect(latest?.accountState).toBe("unauthenticated");
    expect(latest?.profile).toBeNull();
    expect(mocks.readAccountState).toHaveBeenCalledOnce();
  });

  it("shows the account to somebody who signed in in another tab and comes back", async () => {
    expect((await render()).accountState).toBe("unauthenticated");

    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    mocks.readAccountState.mockResolvedValue({ state: "allowed", profile: PROFILE });
    await comeBack();

    expect(latest?.accountState).toBe("allowed");
    expect(latest?.profile).toStrictEqual(PROFILE);
  });

  it("asks the server no second time when nobody signed in or out meanwhile", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    mocks.readAccountState.mockResolvedValue({ state: "allowed", profile: PROFILE });
    await render();

    await comeBack();
    await comeBack();

    expect(mocks.readAccountState).toHaveBeenCalledOnce();
  });

  it("asks nothing on the way back where the page brought the account or shows none", async () => {
    await render({ known: { state: "pending", profile: PROFILE } });
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    await comeBack();
    await render({ enabled: false });
    await comeBack();

    expect(mocks.readAccountState).not.toHaveBeenCalled();
  });

  it("reports a failed lookup and keeps the signed-out navbar", async () => {
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/`;
    const failure = new Error("offline");
    mocks.readAccountState.mockRejectedValue(failure);

    expect((await render()).accountState).toBe("unauthenticated");
    expect(mocks.report).toHaveBeenCalledWith(failure);
  });
});
