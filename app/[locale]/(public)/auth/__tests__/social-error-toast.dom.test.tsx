import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { SignInEntry } from "@/app/[locale]/(entry)/auth/signin/sign-in-entry";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  error: vi.fn(),
  push: vi.fn(),
  resolveSignInEntryAction: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useSearchParams: () => mocks.searchParams,
}));
vi.mock("next-intl", () => {
  const translate = Object.assign((key: string) => key, { rich: () => null });
  return { useLocale: () => "en", useTranslations: () => translate };
});
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/auth/signin",
  useRouter: () => mocks,
  IntlLink: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({}));
vi.mock("@/app/[locale]/(entry)/auth/signin/actions", () => ({
  resolveSignInEntryAction: mocks.resolveSignInEntryAction,
}));
vi.mock("@/app/[locale]/(entry)/auth/signin/auth-method-tabs", () => ({
  AuthMethodTabs: () => null,
  AuthMethodActions: () => null,
}));

import { SignInEntryForm } from "@/app/[locale]/(entry)/auth/signin/sign-in-entry-form";
import { SignUpForm } from "@/app/[locale]/(entry)/auth/signup/sign-up-form";
import { EntryStoreProvider } from "@/app/stores/entry-store.provider";

const NO_PROVIDERS = { google: false, microsoft: false };
const TODAY = ["AuthSocialErrors.addressNotConfirmed"];
const WITHOUT_MAIL = ["AuthSocialErrors.addressNotConfirmedServerLog", { duration: 15_000 }];

let container: HTMLDivElement;
let root: Root;
let answer: (entry: SignInEntry) => Promise<void>;
let fail: () => Promise<void>;

async function open(path: string, form: ReactNode) {
  window.history.replaceState({}, "", path);
  mocks.searchParams = new URLSearchParams(window.location.search);
  await act(async () => {
    root.render(
      <EntryStoreProvider appMode="self-hosted" locale="en">
        {form}
      </EntryStoreProvider>,
    );
    await Promise.resolve();
  });
  await vi.advanceTimersByTimeAsync(0);
}

const openSignIn = (error: string) =>
  open(`/en/auth/signin?error=${error}`, <SignInEntryForm socialProviders={NO_PROVIDERS} />);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.resolveSignInEntryAction.mockReturnValue(
    new Promise<SignInEntry>((resolve, reject) => {
      const settle = (done: () => void) =>
        act(async () => {
          done();
          await vi.advanceTimersByTimeAsync(0);
        });
      answer = (entry) => settle(() => resolve(entry));
      fail = () => settle(() => reject(new Error("offline")));
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState({}, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a provider that does not confirm the address of a member", () => {
  it.each([
    ["the magic link on a server with mail", true, TODAY],
    ["an account with a password, for 15 seconds, on a server without mail", false, WITHOUT_MAIL],
  ])("leads the sign-in page to %s, once it knows the server", async (_, sendsEmail, message) => {
    await openSignIn("address_not_confirmed");
    expect(mocks.error).not.toHaveBeenCalled();

    await answer({ sendsEmail });

    expect(mocks.error.mock.calls).toEqual([message]);
    expect(window.location.search).toBe("");
  });

  it("keeps the usual message when the sign-in page cannot ask the server", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await openSignIn("address_not_confirmed");

    await fail();

    expect(mocks.error.mock.calls).toContainEqual(TODAY);
  });

  it.each([
    ["the magic link on a server with mail", true, TODAY],
    ["an account with a password, for 15 seconds, on a server without mail", false, WITHOUT_MAIL],
  ])("leads the sign-up page to %s", async (_, sendsEmail, message) => {
    await open(
      "/en/auth/signup?error=address_not_confirmed",
      <SignUpForm sendsEmail={sendsEmail} socialProviders={NO_PROVIDERS} />,
    );

    expect(mocks.error.mock.calls).toEqual([message]);
  });
});

describe("every other message after a sign-in that failed", () => {
  it("is shown at once and only once, whatever the server answers", async () => {
    await openSignIn("access_denied");
    expect(mocks.error.mock.calls).toEqual([["AuthSocialErrors.accessDenied"]]);

    await answer({ sendsEmail: false });

    expect(mocks.error).toHaveBeenCalledOnce();
  });

  it("still offers a new password for an account that has one", async () => {
    await openSignIn("account_not_linked");

    expect(mocks.error).toHaveBeenCalledExactlyOnceWith(
      "AuthSocialErrors.accountNotLinked",
      expect.objectContaining({ duration: 15_000, action: expect.objectContaining({ label: expect.any(String) }) }),
    );
  });
});
