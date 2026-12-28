import type { RootStore } from "@/core/stores/root.store";
import type { ApiKey } from "@/features/api-key/get-api-keys.interactor";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppModalCloseContext } from "@/components/modal/app-modal-close-context";

const testContext = vi.hoisted(() => ({
  rootStore: null as RootStore | null,
}));

vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => testContext.rootStore,
}));

vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(account)/actions", () => ({
  createApiKeyAction: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () =>
    Object.assign((key: string) => key, {
      rich: (key: string, values?: Record<string, (chunks: string) => ReactNode>) =>
        createElement("span", null, key, " ", values?.guide?.("guide")),
    }),
}));

vi.mock("@/components/modal/app-modal", () => ({
  AppModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
  AppModal: ({ actions, children }: { actions?: Array<Record<string, unknown>>; children: ReactNode }) =>
    createElement(
      "div",
      null,
      actions?.length
        ? createElement(
            "div",
            { "data-slot": "app-modal-actions" },
            actions.map((action) =>
              createElement("button", {
                "aria-label": action.label,
                "data-size": "icon",
                "data-variant": action.variant ?? "neutral",
                key: String(action.id),
                type: "button",
              }),
            ),
          )
        : null,
      createElement(
        AppModalCloseContext.Provider,
        { value: { requestClose: vi.fn(), guardsUnsavedChanges: true } },
        children,
      ),
    ),
}));

vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  Tooltip: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: ({ children }: { children: ReactNode }) => createElement("span", null, children),
}));

vi.mock("@/components/modal/hooks/use-delete-confirmation", () => ({
  useDeleteConfirmation: () => ({ showDeleteConfirmation: vi.fn() }),
}));

vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: { children: ReactNode }) => createElement("a", props, children),
  usePathname: () => "/settings/api-keys",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { ApiKeyModalStore } from "../api-key-modal.store";
import { ApiKeyModal } from "../api-key-modal";

function renderModal(
  path: "wizard" | "plain" = "wizard",
  provider?: "openai" | "cursor" | "gemini",
  prepare?: (store: ApiKeyModalStore) => void,
) {
  const rootStore = {
    apiKeysStore: { delete: vi.fn(), refresh: vi.fn() },
    intlStore: {
      formatDescriptiveLongDate: vi.fn(),
      formatDescriptiveShortDateTime: vi.fn(),
    },
    registerModalStore: vi.fn(),
    recordWorkspaceStore: { navigation: null },
    userStore: {
      can: vi.fn().mockReturnValue(true),
      canAccess: vi.fn().mockReturnValue(true),
      user: null,
    },
    workspacesStore: { current: null },
  } as unknown as RootStore;
  const store = new ApiKeyModalStore(rootStore);
  Object.assign(rootStore, { apiKeyModalStore: store });
  store.add();
  if (path === "plain") store.choosePlain();
  if (provider) store.aiConnectionStore.selectProvider(provider);
  prepare?.(store);
  testContext.rootStore = rootStore;

  return renderToStaticMarkup(createElement(ApiKeyModal));
}

function renderViewModal(name = "Gemini", canManage = true) {
  const rootStore = {
    apiKeysStore: { delete: vi.fn(), refresh: vi.fn() },
    intlStore: {
      formatDescriptiveLongDate: vi.fn(),
      formatDescriptiveShortDateTime: vi.fn(() => "date"),
    },
    registerModalStore: vi.fn(),
    recordWorkspaceStore: { navigation: null },
    userStore: {
      can: vi.fn().mockReturnValue(canManage),
      canAccess: vi.fn().mockReturnValue(true),
      user: null,
    },
    workspacesStore: { current: null },
  } as unknown as RootStore;
  const store = new ApiKeyModalStore(rootStore);
  const key: ApiKey = {
    id: "key-1",
    name,
    createdAt: new Date("2026-08-06T12:00:00.000Z"),
    expiresAt: new Date("2027-08-06T12:00:00.000Z"),
    lastRequest: null,
  };

  Object.assign(rootStore, { apiKeyModalStore: store });
  store.view(key);
  testContext.rootStore = rootStore;

  return renderToStaticMarkup(createElement(ApiKeyModal));
}

beforeEach(() => {
  testContext.rootStore = null;
  vi.stubGlobal("window", { location: { origin: "http://localhost:4001" } });
});

describe("ApiKeyModal add wizard", () => {
  it("starts with one standard key option and the same six quick connections", () => {
    const html = renderModal();

    expect(html).not.toContain('data-slot="app-modal-actions"');
    expect(html.match(/data-api-key-option="plain"/g)).toHaveLength(1);
    expect(html.match(/data-provider=/g)).toHaveLength(6);
    expect(html).toContain("ApiKeyModal.quickTitle");
    expect(html).not.toContain("Common.actions.cancel");
    expect(html).not.toContain("Common.actions.back");
    expect(html).not.toContain("OnboardingWizard.ai.choices.skip");
    expect(html).not.toContain("OnboardingWizard.finish");
  });

  it("offers the AI apps first and a key last to somebody who came to connect an app", () => {
    const html = renderModal("wizard", undefined, (store) => store.connectApp());

    expect(html).toMatch(/<h2[^>]*>Connections\.apps\.connect<\/h2>/);
    expect(html).not.toContain("ApiKeyModal.newTitle");
    expect(html.match(/data-provider="[^"]*"/g)?.slice(0, 2)).toEqual([
      'data-provider="claude"',
      'data-provider="openai"',
    ]);
    expect(html.match(/data-api-key-option="plain"/g)).toHaveLength(1);
    expect(html.indexOf('data-api-key-option="plain"')).toBeGreaterThan(html.indexOf("data-other-client"));
  });

  it("calls the form a new key again once somebody who came to connect an app chooses a key", () => {
    const html = renderModal("wizard", undefined, (store) => {
      store.connectApp();
      store.choosePlain();
    });

    expect(html).toMatch(/<h2[^>]*>ApiKeyModal\.newTitle<\/h2>/);
    expect(html).toContain('id="api-key-name"');
  });

  it("keeps the existing named and expiring standard-key form behind its option", () => {
    const html = renderModal("plain");

    expect(html).toContain("Common.actions.back");
    expect(html).not.toContain("ApiKeyModal.backToOptions");
    expect(html).toContain("Common.actions.cancel");
    expect(html).toContain('id="api-key-name"');
    expect(html).toContain('id="api-key-expires"');
    expect(html).toContain("ApiKeyModal.expiresInPlaceholder");
    expect(html).toContain('id="api-key-save"');
  });

  it("colours the name and expiry labels from their form errors although the controls carry scoped ids", () => {
    const html = renderModal("plain", undefined, (store) =>
      store.setError({
        errors: [],
        properties: { name: { errors: ["name"] }, expiresIn: { errors: ["expiresIn"] } },
      }),
    );

    for (const control of ["api-key-name", "api-key-expires"]) {
      const label = new RegExp(`<label[^>]*class="([^"]*)"[^>]*for="${control}"`).exec(html);
      expect(label?.[1]).toContain("text-destructive");
    }
  });

  it("marks the expiry trigger invalid while its error is shown, like the name input", () => {
    const expiryTrigger = (html: string) => /<button[^>]*id="api-key-expires"[^>]*>/.exec(html)?.[0] ?? "";
    const invalid = renderModal("plain", undefined, (store) =>
      store.setError({ errors: [], properties: { expiresIn: { errors: ["expiresIn"] } } }),
    );

    expect(expiryTrigger(invalid)).toContain('aria-invalid="true"');
    expect(expiryTrigger(renderModal("plain"))).not.toContain('aria-invalid="true"');
  });

  it("uses the shared full-card key action for quick connections", () => {
    const html = renderModal("wizard", "cursor");
    const createCard = (html.match(/<button\b[\s\S]*?<\/button>/g) ?? []).find((button) =>
      button.includes("OnboardingWizard.ai.createKey"),
    );

    expect(createCard).toContain('data-api-key-setup="cursor"');
    expect(createCard).toContain("OnboardingWizard.ai.createKeyIntro");
    expect(createCard).toContain("lucide-arrow-right");
  });

  it("shows the quick-connection key's expiry next to its one-time setup", () => {
    const html = renderModal("wizard", "cursor", (store) => {
      store.aiConnectionStore.credentials = {
        cursor: { id: "cursor-id", key: "one-time-secret", expiresAt: new Date("2027-09-24T10:00:00.000Z") },
      };
    });

    expect(html).toContain("one-time-secret");
    expect(html).toMatch(/<p[^>]*>OnboardingWizard\.ai\.install\.expiryNote<\/p>/);
  });

  it("promotes quick-connection titles into the modal header and moves Back into its header actions", () => {
    const html = renderModal("wizard", "openai");

    expect(html.match(/OnboardingWizard\.ai\.screen\.openai\.title/g)).toHaveLength(1);
    expect(html).toContain("OnboardingWizard.ai.openai.methods.chatgpt.title");
    expect(html).toContain("OnboardingWizard.ai.openai.methods.codex.title");
    expect(html).toContain("Common.actions.back");
    expect(html).not.toContain("Common.actions.cancel");
    expect(html).not.toContain("ApiKeyModal.backToOptions");
    expect(html).not.toContain("<h2>OnboardingWizard.ai.screen.setup.title</h2>");
  });

  it("titles a key whose stored name is only spaces as unnamed", () => {
    const html = renderViewModal("   ");
    const contentHeader = html.match(/<div[^>]*data-slot="card-header"[^>]*>[\s\S]*?<\/div>/)?.[0];

    expect(contentHeader).toContain("ApiKeysCard.unnamed");
  });

  it("places the view-mode Delete action in the modal rail instead of the content header", () => {
    const html = renderViewModal();
    const actionRail = html.match(/<div data-slot="app-modal-actions">[\s\S]*?<\/div>/)?.[0];
    const contentHeader = html.match(/<div[^>]*data-slot="card-header"[^>]*>[\s\S]*?<\/div>/)?.[0];

    expect(actionRail).toContain('aria-label="Common.actions.delete"');
    expect(actionRail).toContain('data-size="icon"');
    expect(actionRail).toContain('data-variant="destructive"');
    expect(contentHeader).toContain("Gemini");
    expect(contentHeader).not.toContain("Common.actions.delete");
  });

  it("says what happens while a key is made, and shows the name and the kind of a saved one", () => {
    const heading = (html: string) => html.match(/<h2[^>]*>[^<]*<\/h2>(?:<p[^>]*>[^<]*<\/p>)?/)?.[0];

    for (const html of [renderModal(), renderModal("plain")])
      expect(heading(html)).toMatch(/^<h2[^>]*>ApiKeyModal\.newTitle<\/h2>$/);
    expect(heading(renderViewModal())).toMatch(/^<h2[^>]*>Gemini<\/h2><p[^>]*>ApiKeyModal\.title<\/p>$/);
  });

  it("offers no Delete action to a role that can read keys but not manage them", () => {
    const html = renderViewModal("Gemini", false);

    expect(html).not.toContain('data-slot="app-modal-actions"');
    expect(html).not.toContain("Common.actions.delete");
    expect(html).toContain("Gemini");
  });
});
