import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ leavePage: vi.fn(), reloadPage: vi.fn(), verifyEmailCodeAction: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("@/app/stores/entry-store.provider", () => ({ useEntryStore: () => ({ signInStore: {} }) }));
vi.mock("@/core/browser/leaving-page", () => ({ leavePage: mocks.leavePage, reloadPage: mocks.reloadPage }));
vi.mock("@/hooks/use-refresh-on-tab-return", () => ({ useRefreshOnTabReturn: vi.fn() }));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({
  resendVerificationEmailFromAuthAction: vi.fn(),
  verifyEmailCodeAction: mocks.verifyEmailCodeAction,
}));

import { VerifyEmailCard } from "../verify-email-card";

const CONNECTOR = "/api/auth/mcp/authorize?client_id=abc";

let container: HTMLDivElement;
let root: Root;

function show(props: { email?: string; onboardingIntent?: string; pendingSignup?: boolean }) {
  act(() => root.render(<VerifyEmailCard {...props} />));
}

async function enterCode() {
  const field = container.querySelector<HTMLInputElement>("#verify-email-code");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, "123456");
    field?.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  mocks.verifyEmailCodeAction.mockResolvedValue({ ok: true, next: CONNECTOR });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the page for the code after the right code", () => {
  it("keeps the busy form until the page is left, although the sign-up is over", async () => {
    show({ email: "first@example.com", pendingSignup: true });
    await enterCode();
    show({ email: undefined, pendingSignup: false });

    expect(mocks.leavePage).toHaveBeenCalledExactlyOnceWith(CONNECTOR);
    expect(container.querySelector<HTMLButtonElement>("#verify-email-submit")?.disabled).toBe(true);
    expect(container.textContent).not.toContain("VerifyEmailCard.signedOutBody");
    expect(container.querySelector("#verify-email-sign-in-link")).toBeNull();
  });

  it("stays with an invitation instead of the way back of an older sign-up", async () => {
    show({ email: "first@example.com", onboardingIntent: "signed.intent", pendingSignup: true });
    await enterCode();

    expect(mocks.leavePage).not.toHaveBeenCalled();
    expect(mocks.reloadPage).toHaveBeenCalledOnce();
  });
});
