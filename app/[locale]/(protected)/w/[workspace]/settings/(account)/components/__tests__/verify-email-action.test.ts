import type { ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/modal/app-modal", () => ({
  AppModal: ({ children }: { children: ReactNode }) => children,
  AppModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
}));
vi.mock("@/components/shared/copyable-code", () => ({
  CopyableCode: ({ id }: { id: string }) => createElement("code", { id }),
}));
vi.mock("@/app/components/auth/email-code-form", () => ({ EmailCodeForm: () => null }));

import { VerifyEmailAction } from "../verify-email-action";

const markupOf = (codeInServerLog: boolean) =>
  renderToStaticMarkup(createElement(VerifyEmailAction, { codeInServerLog, email: "owner@example.com" }));

describe("VerifyEmailAction", () => {
  it("names the icon-only verify action in the top bar", () => {
    const markup = markupOf(false);

    expect(markup).toContain('id="settings-profile-verify-email"');
    expect(markup).toContain('aria-label="EmailVerification.verify"');
    expect(markup).toContain("lucide-mail-warning");
  });

  it("announces an email only where the server sends one, otherwise names the app log", () => {
    const sent = markupOf(false);
    expect(sent).toContain("EmailVerification.dialogBody");
    expect(sent).not.toContain("settings-verify-email-log-command");

    const logged = markupOf(true);
    expect(logged).toContain("VerifyEmailCard.bodyServerLog");
    expect(logged).toContain('id="settings-verify-email-log-command"');
    expect(logged).not.toContain("EmailVerification.dialogBody");
  });
});
