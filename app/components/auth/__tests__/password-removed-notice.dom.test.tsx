import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  forget: vi.fn(),
  push: vi.fn(),
  request: vi.fn(),
  success: vi.fn(),
  translate: (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key),
  warning: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => mocks.translate }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, warning: mocks.warning } }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => mocks }));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({
  forgetPasswordRemovedAction: mocks.forget,
  requestOwnPasswordResetAction: mocks.request,
}));

import { PasswordRemovedNotice } from "../password-removed-notice";

let root: Root;

async function showNotice() {
  act(() => root.render(<PasswordRemovedNotice />));
  await vi.runAllTimersAsync();
}

async function pressButton() {
  const options = mocks.warning.mock.calls[0]?.[1] as { action: { onClick: () => void } };
  options.action.onClick();
  await vi.runAllTimersAsync();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.forget.mockResolvedValue(undefined);
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("the notice after a sign-in link removed the password", () => {
  it("says so, forgets the mark at once and sends no mail by itself", async () => {
    await showNotice();

    expect(mocks.warning).toHaveBeenCalledExactlyOnceWith(
      "PasswordRemovedNotice.body",
      expect.objectContaining({ action: expect.objectContaining({ label: "PasswordRemovedNotice.setPassword" }) }),
    );
    expect(mocks.forget).toHaveBeenCalledOnce();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("asks for the password mail and says where it went", async () => {
    mocks.request.mockResolvedValue({ sentTo: "owner@example.com" });
    await showNotice();
    await pressButton();

    expect(mocks.success).toHaveBeenCalledExactlyOnceWith("AuthMethods.magicLink.sentTitle", {
      description: 'ForgotPasswordForm.sentBody {"email":"owner@example.com"}',
    });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("leads to the ordinary form when the session has ended meanwhile", async () => {
    mocks.request.mockResolvedValue({ sentTo: null });
    await showNotice();
    await pressButton();

    expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/auth/forgot-password");
    expect(mocks.success).not.toHaveBeenCalled();
  });
});
