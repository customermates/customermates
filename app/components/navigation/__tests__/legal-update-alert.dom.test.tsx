import type { ReactNode } from "react";

import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const legalDocuments = vi.hoisted(() => ({ move: null as { route: "plain" } | null }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/constants/legal-documents", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get SUBSCRIPTION_MOVE() {
    return legalDocuments.move;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDescriptiveShortDate: () => "1 March" }),
}));

import { SidebarProvider } from "@/components/ui/sidebar";

import { LegalUpdateAlert } from "../legal-update-alert";

function alertText(isSystemAdministrator: boolean) {
  return renderToString(
    <SidebarProvider>
      <LegalUpdateAlert
        status={{
          contractAccepted: false,
          contractNoticeSent: true,
          effectiveAt: "2027-03-01T00:00:00.000Z",
          isSystemAdministrator,
          mustAccept: false,
          subscriptionMove: null,
        }}
        onNavigate={() => undefined}
      />
    </SidebarProvider>,
  );
}

describe("LegalUpdateAlert", () => {
  beforeEach(() => {
    legalDocuments.move = null;
  });

  it("tells administrators that they must accept a usual update", () => {
    expect(alertText(true)).toContain("LegalUpdateAlert.adminDescription");
  });

  it("asks administrators to accept while the subscriptions move", () => {
    legalDocuments.move = { route: "plain" };

    expect(alertText(true)).toContain("LegalUpdateAlert.moveDescription");
    expect(alertText(true)).not.toContain("LegalUpdateAlert.adminDescription");
    expect(alertText(false)).toContain("LegalUpdateAlert.memberDescription");
  });
});
