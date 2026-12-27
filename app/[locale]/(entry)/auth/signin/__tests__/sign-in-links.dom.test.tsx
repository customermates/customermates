import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { SignInEntry } from "../sign-in-entry";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resolveSignInEntryAction = vi.hoisted(() => vi.fn());
const fetchedInView = vi.hoisted((): string[] => []);

vi.mock("../actions", () => ({ resolveSignInEntryAction }));
vi.mock("../auth-method-tabs", () => ({
  AuthMethodTabs: ({ password }: { password: ReactNode }) => password,
  AuthMethodActions: () => null,
}));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({}));
vi.mock("@/app/[locale]/(public)/auth/social-error-toast", () => ({ SocialErrorToast: () => null }));
vi.mock("@/components/forms/form-checkbox", () => ({ FormCheckbox: () => null }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/auth/signin",
  useRouter: () => ({ push: vi.fn() }),
  IntlLink: ({ children, href, prefetch }: { children: ReactNode; href: string; prefetch?: boolean }) => {
    if (prefetch !== false) fetchedInView.push(href);
    return <a href={href}>{children}</a>;
  },
}));
vi.mock("next-intl", () => {
  const translate = Object.assign((key: string) => key, {
    rich: (_: string, parts: Record<string, (chunks: ReactNode) => ReactNode>) => parts.registerLink?.("Sign up"),
  });
  return { useLocale: () => "en", useTranslations: () => translate };
});

import { EntryStoreProvider } from "@/app/stores/entry-store.provider";
import { IDLE_FALLBACK_MS } from "@/core/utils/when-page-rests";
import { SignInEntryForm } from "../sign-in-entry-form";

let container: HTMLDivElement;
let root: Root;
let answer: (entry: SignInEntry) => Promise<void>;

async function openSignIn(address: string) {
  window.history.replaceState({}, "", address);
  await act(async () => {
    root.render(
      <EntryStoreProvider appMode="cloud" locale="en">
        <SignInEntryForm socialProviders={{ google: false, microsoft: false }} />
      </EntryStoreProvider>,
    );
    await Promise.resolve();
  });
}

function letPageRest() {
  act(() => {
    vi.advanceTimersByTime(IDLE_FALLBACK_MS);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  fetchedInView.length = 0;
  resolveSignInEntryAction.mockReturnValue(
    new Promise<SignInEntry>((resolve) => {
      answer = (entry) =>
        act(async () => {
          resolve(entry);
          await Promise.resolve();
        });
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
});

describe("the pages behind the links of the sign-in form", () => {
  it("are fetched once the page has come to rest, not while it loads", async () => {
    await openSignIn("/en/auth/signin");
    await answer({});
    expect(fetchedInView).toEqual([]);

    letPageRest();

    expect(new Set(fetchedInView)).toEqual(new Set(["/auth/signup", "/auth/forgot-password"]));
  });

  it("are fetched with the invitation that is known only after the page has come to rest", async () => {
    await openSignIn("/en/auth/signin?intent=signed.intent");
    letPageRest();
    expect(fetchedInView).toEqual([]);

    await answer({ inviterName: "Invite Admin", onboardingIntent: "signed.intent" });

    expect(new Set(fetchedInView)).toEqual(
      new Set(["/auth/signup?intent=signed.intent", "/auth/forgot-password?intent=signed.intent"]),
    );
  });

  it("are fetched with the campaign of the visit", async () => {
    await openSignIn("/en/auth/signin?utm_source=google");
    await answer({});
    letPageRest();

    expect(fetchedInView).toContain("/auth/signup?utm_source=google");
    expect(fetchedInView).not.toContain("/auth/signup");
  });

  it("take the way back to the app that asked for the sign-in along, and no other page", async () => {
    const authorize = "/api/auth/mcp/authorize?client_id=abc&prompt=consent";
    await openSignIn("/en/auth/signin");
    await answer({ callbackURL: authorize });
    letPageRest();
    expect(fetchedInView).toContain(`/auth/signup?callbackURL=${encodeURIComponent(authorize)}`);

    fetchedInView.length = 0;
    await openSignIn("/en/auth/signin");
    act(() => root.unmount());
    root = createRoot(container);
    await openSignIn("/en/auth/signin");
    await answer({ callbackURL: "/en/w/studio/dashboard" });
    letPageRest();
    expect(fetchedInView).toContain("/auth/signup");
  });
});
