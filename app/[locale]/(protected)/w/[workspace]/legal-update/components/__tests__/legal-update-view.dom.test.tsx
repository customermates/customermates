import type { ReactNode } from "react";

import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const legalDocuments = vi.hoisted(() => ({ move: null as { route: "plain" } | null }));
const workspaces = vi.hoisted(() => [
  { companyId: "company-1", name: "Hansen Logistik", createdAt: new Date("2026-01-01T00:00:00.000Z") },
  { companyId: "company-2", name: "Bergmann Steuern", createdAt: new Date("2026-02-01T00:00:00.000Z") },
]);

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { workspace?: string }) =>
    values?.workspace ? `${key}:${values.workspace}` : key,
}));
vi.mock("@/constants/legal-documents", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get SUBSCRIPTION_MOVE() {
    return legalDocuments.move;
  },
}));
vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    legalUpdateStore: { checked: false },
    loadingOverlayStore: { isLoading: false },
    workspacesStore: { current: workspaces[1], items: workspaces },
  }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatDescriptiveLongDate: () => "1 March 2027" }),
}));

import { LegalUpdateView } from "../legal-update-view";

function viewText(isSystemAdministrator: boolean) {
  return renderToString(
    <LegalUpdateView
      status={{
        contractAccepted: false,
        contractNoticeSent: true,
        effectiveAt: "2027-03-01T00:00:00.000Z",
        isSystemAdministrator,
        mustAccept: false,
        subscriptionMove: null,
      }}
    />,
  );
}

describe("LegalUpdateView", () => {
  beforeEach(() => {
    legalDocuments.move = null;
  });

  it("names the usual deadline to everybody", () => {
    expect(viewText(true)).toContain("LegalUpdateView.subtitle");
    expect(viewText(false)).toContain("LegalUpdateView.subtitle");
  });

  it("names the workspace an administrator accepts for", () => {
    expect(viewText(true)).toContain("LegalUpdateView.workspace:Bergmann Steuern");
    expect(viewText(false)).not.toContain("LegalUpdateView.workspace");
  });

  it("asks administrators to accept while the subscriptions move", () => {
    legalDocuments.move = { route: "plain" };

    expect(viewText(true)).toContain("LegalUpdateView.moveSubtitle");
    expect(viewText(false)).toContain("LegalUpdateView.subtitle");
  });
});
