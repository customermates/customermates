import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { RootStore } from "@/core/stores/root.store";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ rootStore: undefined as RootStore | undefined, info: "" }));

vi.mock("@/app/[locale]/(public)/auth/actions", () => ({ requestPasswordResetAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams({ info: harness.info }) }));
vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign((key: string) => key, {
      rich: (key: string, values: { backToSignInLink: (children: ReactNode) => ReactNode }) =>
        values.backToSignInLink(key),
    }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: vi.fn() }));
vi.mock("@/components/shared/themed-image", () => ({ ThemedImage: () => null }));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ href, children }: { href: string; children?: ReactNode }) => createElement("a", { href }, children),
}));

import { ForgotPasswordForm } from "../forgot-password-form";
import { ForgotPasswordStore } from "../forgot-password.store";

let container: HTMLDivElement;
let root: Root;

function render(emailConfigured: boolean) {
  act(() => root.render(createElement(ForgotPasswordForm, { emailConfigured, onboardingIntent: "invite-a" })));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  harness.info = "";
  const rootStore = {} as unknown as RootStore;
  Object.assign(rootStore, { forgotPasswordStore: new ForgotPasswordStore(rootStore) });
  harness.rootStore = rootStore;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  harness.rootStore = undefined;
});

describe("ForgotPasswordForm", () => {
  it("asks for the address and offers the link where email is configured", () => {
    render(true);

    expect(container.querySelector("#email")).not.toBeNull();
    expect(container.querySelector("button[type=submit]")?.textContent).toBe("ForgotPasswordForm.sendCta");
    expect(container.textContent).not.toContain("ForgotPasswordForm.emailNotConfigured");
  });

  it("says that no link can come and asks for nothing where email is not configured", () => {
    harness.info = "RESET_LINK_INVALID";
    render(false);

    expect(container.querySelector("[role=note]")?.textContent).toBe("ForgotPasswordForm.emailNotConfigured");
    expect(container.querySelector("input, button")).toBeNull();
    expect(container.textContent).not.toContain("ForgotPasswordForm.resetLinkInvalid");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/auth/signin?intent=invite-a");
  });
});
