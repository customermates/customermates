import type { ReactNode } from "react";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { APP_LOCALES } from "@/i18n/locale-registry";
import { CONFIRMATION_CODE_LOG_COMMAND } from "@/features/auth/email-code";

vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
vi.mock("@/app/stores/entry-store.provider", () => ({ useEntryStore: () => ({ signInStore: {} }) }));
vi.mock("@/core/browser/leaving-page", () => ({ leavePage: vi.fn(), reloadPage: vi.fn() }));
vi.mock("@/hooks/use-refresh-on-tab-return", () => ({ useRefreshOnTabReturn: vi.fn() }));
vi.mock("@/app/[locale]/(public)/auth/actions", () => ({
  resendVerificationEmailFromAuthAction: vi.fn(),
  verifyEmailCodeAction: vi.fn(),
}));

import { VerifyEmailCard } from "../verify-email-card";

type Copy = { VerifyEmailCard: Record<string, string> };

function catalog(locale: string): Copy {
  return JSON.parse(readFileSync(join(process.cwd(), "i18n", "locales", `${locale}.json`), "utf8")) as Copy;
}

function render(codeInServerLog: boolean) {
  return renderToStaticMarkup(
    createElement(VerifyEmailCard, { codeInServerLog, email: "first@example.com", pendingSignup: true }),
  );
}

describe("VerifyEmailCard", () => {
  it("points to the mailbox when the server sends email", () => {
    const html = render(false);

    expect(html).toContain("VerifyEmailCard.body");
    expect(html).toContain("VerifyEmailCard.existingAccountNote");
    expect(html).not.toContain("ServerLog");
    expect(html).not.toContain("docker compose");
  });

  it("points to the app log and shows the command to read it when the server sends no email", () => {
    const html = render(true);

    expect(html).toContain("VerifyEmailCard.bodyServerLog");
    expect(html).toContain("VerifyEmailCard.existingAccountNoteServerLog");
    expect(html).toContain(CONFIRMATION_CODE_LOG_COMMAND.replaceAll('"', "&quot;"));
  });

  it.each(APP_LOCALES)("promises no email in the %s text for a server without one", (locale) => {
    const { bodyServerLog } = catalog(locale).VerifyEmailCard;

    expect(bodyServerLog).toContain("<strong>{email}</strong>");
    expect(bodyServerLog).not.toEqual(catalog(locale).VerifyEmailCard.body);
  });
});
