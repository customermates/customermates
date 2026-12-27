import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ prefetch: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
const signUpWithEmailAction = vi.hoisted(() => vi.fn());
const verifyEmailCodeAction = vi.hoisted(() => vi.fn());
const leaving = vi.hoisted(() => ({ isLeavingPage: () => false, leavePage: vi.fn(), reloadPage: vi.fn() }));
const fetchedInView = vi.hoisted((): string[] => []);

vi.mock("@/core/browser/leaving-page", () => leaving);
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({ signUpWithEmailAction, verifyEmailCodeAction }));
vi.mock("@/app/[locale]/(public)/auth/social-error-toast", () => ({ SocialErrorToast: () => null }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/auth/verify-email",
  useRouter: () => router,
  IntlLink: ({ children, href, prefetch }: { children: ReactNode; href: string; prefetch?: boolean }) => {
    if (prefetch !== false) fetchedInView.push(href);
    return <a href={href}>{children}</a>;
  },
}));
vi.mock("next-intl", () => {
  const translate = Object.assign((key: string) => key, { rich: () => null });
  return { useLocale: () => "en", useTranslations: () => translate };
});
vi.mock("../auth/signin/actions", () => ({}));

import { EntryStoreProvider } from "@/app/stores/entry-store.provider";
import { IDLE_FALLBACK_MS } from "@/core/utils/when-page-rests";

import { readRememberedAuthMethod } from "../auth/signin/auth-method-state";
import { SignUpForm } from "../auth/signup/sign-up-form";
import { VerifyEmailCard } from "../auth/verify-email/verify-email-card";

const MISTYPED = "new@exmaple.com";
const TYPED = { email: MISTYPED, password: "Typed-once-1" };
const AUTHORIZE = "/api/auth/mcp/authorize?client_id=abc&prompt=consent";
const SIGN_UP = <SignUpForm socialProviders={{ google: false, microsoft: false }} />;

let container: HTMLDivElement;
let root: Root;

async function open(page: ReactNode) {
  await act(async () => {
    root.render(
      <EntryStoreProvider appMode="cloud" locale="en">
        {page}
      </EntryStoreProvider>,
    );
    await Promise.resolve();
  });
}

function element<T extends Element>(selector: string): T {
  const found = container.querySelector<T>(selector);
  if (!found) throw new Error(`The page shows no ${selector}`);
  return found;
}

function submitButton() {
  return element<HTMLButtonElement>('button[type="submit"]');
}

function typeInto(selector: string, value: string) {
  const field = element<HTMLInputElement>(selector);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function signUp() {
  await open(SIGN_UP);
  for (const [id, value] of Object.entries(TYPED)) typeInto(`#${id}`, value);
  await act(async () => {
    submitButton().click();
    await Promise.resolve();
  });
}

function comeBackToTheTab() {
  for (const state of ["hidden", "visible"] as const) {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.clearAllMocks();
  fetchedInView.length = 0;
  signUpWithEmailAction.mockImplementation(() => Promise.resolve().then(() => redirect("/en/auth/verify-email")));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the page for the code after a sign-up with a password", () => {
  it("leaves the form as it was typed, ready to be sent again", async () => {
    await signUp();
    expect(signUpWithEmailAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(TYPED));
    expect(submitButton().disabled, "the form is on the screen until the next page is there").toBe(true);

    await open(<VerifyEmailCard pendingSignup email={MISTYPED} />);
    expect(element("#verify-email-code")).toBeTruthy();

    await open(SIGN_UP);

    const kept = Object.keys(TYPED).map((id) => [id, element<HTMLInputElement>(`#${id}`).value]);
    expect(Object.fromEntries(kept)).toEqual(TYPED);
    expect(submitButton().disabled).toBe(false);
  });

  it("is read again when somebody comes back to its tab, although the form was left while it was busy", async () => {
    await signUp();
    await open(<VerifyEmailCard pendingSignup email={MISTYPED} />);
    expect(router.refresh).not.toHaveBeenCalled();

    comeBackToTheTab();

    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("leads back to the form for another address, with the invitation or the way back", async () => {
    const wayToTheForm = () => fetchedInView.filter((href) => href.startsWith("/auth/signup"));
    const rest = () =>
      act(() => {
        vi.advanceTimersByTime(IDLE_FALLBACK_MS);
      });

    await open(<VerifyEmailCard pendingSignup email={MISTYPED} wayBack={AUTHORIZE} />);
    rest();
    expect(wayToTheForm()).toEqual([`/auth/signup?callbackURL=${encodeURIComponent(AUTHORIZE)}`]);

    fetchedInView.length = 0;
    await open(<VerifyEmailCard pendingSignup email={MISTYPED} onboardingIntent="signed.intent" />);
    expect(wayToTheForm()).toContain("/auth/signup?intent=signed.intent");
  });

  it.each([
    ["the way back of the sign-up", { ok: true, next: AUTHORIZE }, [[AUTHORIZE]], 0],
    ["the same page, which moves on by itself", { ok: true }, [], 1],
  ])("opens %s after the right code", async (_, answer, opened, reloaded) => {
    verifyEmailCodeAction.mockResolvedValue(answer);
    await open(<VerifyEmailCard pendingSignup email={MISTYPED} />);

    typeInto("#verify-email-code", "123456");
    await act(async () => {
      await Promise.resolve();
    });

    expect(leaving.leavePage.mock.calls).toEqual(opened);
    expect(leaving.reloadPage).toHaveBeenCalledTimes(reloaded);
  });
});

describe("the page for the code of somebody who is signed out", () => {
  it("fetches the page for a forgotten password once it has come to rest, not while it loads", async () => {
    await open(<VerifyEmailCard />);
    expect(fetchedInView).toEqual([]);

    act(() => {
      vi.advanceTimersByTime(IDLE_FALLBACK_MS);
    });

    expect(new Set(fetchedInView)).toEqual(new Set(["/auth/forgot-password"]));
  });

  it("opens the sign-in page on the tab for a link by mail", async () => {
    await open(<VerifyEmailCard codeInServerLog />);
    expect(container.querySelector("#verify-email-sign-in-link"), "a server that sends no mail").toBeNull();
    await open(<VerifyEmailCard wayBack="/connect-agent" />);

    act(() => element<HTMLButtonElement>("#verify-email-sign-in-link").click());

    expect(router.push).toHaveBeenCalledExactlyOnceWith("/auth/signin?callbackURL=%2Fconnect-agent");
    expect(readRememberedAuthMethod()).toBe("magicLink");
    window.localStorage.clear();
  });
});
