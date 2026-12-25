import type { AccountState } from "@/features/auth/account-state";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const visit = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("@/app/[locale]/actions", () => ({ readMarketingAccountAction: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => visit.pathname }));
vi.mock("../public-scrollport", () => ({
  PublicScrollport: ({ accountState, hasValidSession }: { accountState: AccountState; hasValidSession: boolean }) =>
    `${accountState}, ${hasValidSession ? "signed in" : "signed out"}`,
}));

import { MarketingShell } from "../marketing-shell";

let container: HTMLDivElement;
let root: Root;

function headerOn(pathname: string, state: AccountState) {
  visit.pathname = pathname;
  act(() => {
    root.render(
      <MarketingShell account={{ state, profile: null }} appMode="cloud">
        {null}
      </MarketingShell>,
    );
  });
  return container.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

describe("the account in the header of the public pages", () => {
  it.each(["unregistered", "overdueVerification", "allowed"] as const)(
    "waits for its code on the page that asks for it, whatever else it may do (%s)",
    (state) => {
      expect(headerOn("/auth/verify-email", state)).toBe("overdueVerification, signed in");
    },
  );

  it("is nobody's for a visitor who is signed out, on that page too", () => {
    expect(headerOn("/auth/verify-email", "unauthenticated")).toBe("unauthenticated, signed out");
  });

  it.each([
    ["/pricing", "unregistered"],
    ["/pricing", "overdueVerification"],
    ["/pricing", "allowed"],
    ["/auth/signin", "allowed"],
    ["/auth/signup", "allowed"],
  ] as const)("is shown as it is elsewhere (%s, %s)", (pathname, state) => {
    expect(headerOn(pathname, state)).toBe(`${state}, signed in`);
  });
});
