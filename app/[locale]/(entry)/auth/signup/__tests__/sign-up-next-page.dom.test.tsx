import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ prefetch: vi.fn(), push: vi.fn() }));

vi.mock("../../signin/actions", () => ({}));
vi.mock("../../signin/auth-method-tabs", () => ({
  AuthMethodTabs: ({ password }: { password: ReactNode }) => password,
  AuthMethodActions: () => null,
}));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({}));
vi.mock("@/app/[locale]/(public)/auth/social-error-toast", () => ({ SocialErrorToast: () => null }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/auth/signup",
  useRouter: () => router,
  IntlLink: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("next-intl", () => {
  const translate = Object.assign((key: string) => key, { rich: () => null });
  return { useLocale: () => "en", useTranslations: () => translate };
});

import { EntryStoreProvider } from "@/app/stores/entry-store.provider";
import { IDLE_FALLBACK_MS } from "@/core/utils/when-page-rests";

import { SignUpForm } from "../sign-up-form";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  router.prefetch.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("the page for the code that comes after a sign-up with a password", () => {
  it.each([
    ["a new visitor", undefined],
    ["an invited visitor", "signed.intent"],
  ])("is fetched for %s once the form has come to rest, not while it loads", (_, invitationIntent) => {
    act(() => {
      root.render(
        <EntryStoreProvider appMode="cloud" locale="en">
          <SignUpForm invitationIntent={invitationIntent} socialProviders={{ google: false, microsoft: false }} />
        </EntryStoreProvider>,
      );
    });
    expect(router.prefetch).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(IDLE_FALLBACK_MS);
    });

    expect(router.prefetch).toHaveBeenCalledExactlyOnceWith("/auth/verify-email");
  });
});
