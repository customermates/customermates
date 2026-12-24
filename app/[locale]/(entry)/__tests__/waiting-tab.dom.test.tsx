import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { EntryStore } from "@/app/stores/entry.store";
import type { SignInEntry } from "../auth/signin/sign-in-entry";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ isLeavingPage: vi.fn(), leavePage: vi.fn(), reloadPage: vi.fn() }));
const resolveSignInEntryAction = vi.hoisted(() => vi.fn());

vi.mock("@/core/browser/leaving-page", () => page);
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({}));
vi.mock("@/app/[locale]/(public)/auth/social-error-toast", () => ({ SocialErrorToast: () => null }));
vi.mock("@/app/components/navigation/marketing-shell", () => ({
  MarketingShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/forms/form-checkbox", () => ({ FormCheckbox: () => null }));
vi.mock("@/components/shared/loading-overlay", () => ({ LoadingOverlay: () => null }));
vi.mock("@/components/shared/translation-sync", () => ({ TranslationSync: () => null }));
vi.mock("@/components/shared/unexpected-error-toaster", () => ({ UnexpectedErrorToaster: () => null }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/auth/signin",
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn() }),
  IntlLink: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("next-intl", () => {
  const translate = Object.assign((key: string) => key, { rich: () => null });
  return { useLocale: () => "en", useTranslations: () => translate };
});
vi.mock("../auth/signin/actions", () => ({ resolveSignInEntryAction }));
vi.mock("../auth/signin/auth-method-tabs", () => ({
  AuthMethodTabs: ({ password }: { password: ReactNode }) => password,
  AuthMethodActions: () => null,
}));

import { EntryStoreProvider, useEntryStore } from "@/app/stores/entry-store.provider";
import { expiredSessionHintCookie, sessionHintCookie } from "@/features/auth/session-hint";

import { SignInEntryForm } from "../auth/signin/sign-in-entry-form";
import { SignUpForm } from "../auth/signup/sign-up-form";
import { EntryShell } from "../entry-shell";

const NO_PROVIDERS = { google: false, microsoft: false };
const OPENED_PAGE = `${window.location.origin}/en/w/acme/automations`;

let container: HTMLDivElement;
let root: Root;
let entryStore: EntryStore;

function StoreOfThePage() {
  entryStore = useEntryStore();
  return null;
}

async function open(form: ReactNode) {
  await act(async () => {
    root.render(
      <EntryStoreProvider appMode="cloud" locale="en">
        <StoreOfThePage />

        <EntryShell appMode="cloud">{form}</EntryShell>
      </EntryStoreProvider>,
    );
    await Promise.resolve();
  });
}

async function openSignIn(entry: SignInEntry = {}) {
  resolveSignInEntryAction.mockResolvedValue(entry);
  await open(<SignInEntryForm socialProviders={NO_PROVIDERS} />);
}

async function openSignUp(invitationIntent?: string) {
  await open(<SignUpForm invitationIntent={invitationIntent} socialProviders={NO_PROVIDERS} />);
}

function switchTo(state: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function comeBack({ signedIn }: { signedIn: boolean }) {
  switchTo("hidden");
  if (signedIn) document.cookie = sessionHintCookie();
  switchTo("visible");
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.cookie = expiredSessionHintCookie();
  vi.restoreAllMocks();
});

describe("a tab that waits with the sign-in form", () => {
  it.each([
    ["the app", undefined, "/"],
    ["the page it was opened for", OPENED_PAGE, OPENED_PAGE],
    ["the invitation", "/auth/invitation?intent=signed.intent", "/auth/invitation?intent=signed.intent"],
    ["the app and not to another site", "https://example.com/en", "/"],
    ["the app when the address makes no sense", "https://", "/"],
  ])("goes on to %s once somebody has signed in in another tab", async (_, callbackURL, destination) => {
    await openSignIn({ callbackURL });

    comeBack({ signedIn: true });

    expect(page.leavePage).toHaveBeenCalledExactlyOnceWith(destination, { replace: true });
  });

  it("stays as it is while nobody has signed in", async () => {
    await openSignIn();

    comeBack({ signedIn: false });

    expect(page.leavePage).not.toHaveBeenCalled();
  });

  it("lets a form finish that is being sent", async () => {
    await openSignIn();
    act(() => entryStore.signInStore.setIsLoading(true));
    comeBack({ signedIn: true });
    expect(page.leavePage).not.toHaveBeenCalled();

    act(() => entryStore.signInStore.setIsLoading(false));

    expect(page.leavePage).toHaveBeenCalledOnce();
  });

  it("does not hold up the way to the next page", async () => {
    await openSignIn();
    page.isLeavingPage.mockReturnValue(true);

    comeBack({ signedIn: true });

    expect(page.leavePage).not.toHaveBeenCalled();
  });
});

describe("a tab that waits with the sign-up form", () => {
  it.each([
    ["the setup of the new account", undefined, "/onboarding"],
    ["the invitation", "signed.intent", "/auth/invitation?intent=signed.intent"],
  ])("goes on to %s once somebody has signed in in another tab", async (_, invitationIntent, destination) => {
    await openSignUp(invitationIntent);

    comeBack({ signedIn: true });

    expect(page.leavePage).toHaveBeenCalledExactlyOnceWith(destination, { replace: true });
  });
});

describe("a form that a visitor opens while signed in, to use another account", () => {
  it.each([
    ["sign-in", openSignIn],
    ["sign-up", openSignUp],
  ])("keeps what is typed into the %s form each time they come back to the tab", async (_, openForm) => {
    document.cookie = sessionHintCookie();
    await openForm();

    comeBack({ signedIn: true });
    comeBack({ signedIn: true });

    expect(page.leavePage).not.toHaveBeenCalled();
    expect(page.reloadPage).not.toHaveBeenCalled();
  });
});
