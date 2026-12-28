import type { ReactElement, ReactNode } from "react";

import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ViewMode } from "@/core/base/base-query-builder";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { WebhookDeliveryStatus } from "@/generated/prisma";
import { WorkspaceVisit } from "@/tests/helpers/workspace-visit";

type Item = { id: string };

vi.mock("next-intl", () => ({ useTranslations: () => Object.assign((key: string) => key, { has: () => false }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => null }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/components/topbar-actions-context", () => ({ useSetTopBarActions: vi.fn() }));
vi.mock("@/components/data-view/use-data-view-sync", () => ({ useDataViewSync: vi.fn() }));
vi.mock("@/components/data-view/data-view-toolbar", () => ({ DataViewToolbar: () => null }));
vi.mock("@/components/data-view/data-view-empty", () => ({ DataViewEmpty: () => null }));
vi.mock("@/components/data-view/data-view-layout", () => ({
  DataViewLayout: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/data-view/data-view-content", () => ({
  DataViewContent: ({ onRowClick, store }: { onRowClick: (item: Item) => void; store: { items: Item[] } }) =>
    store.items.map((item) => createElement("button", { key: item.id, id: item.id, onClick: () => onRowClick(item) })),
}));
vi.mock("@/components/records/record-trigger-fields", () => ({ RecordTriggerFields: () => null }));
vi.mock("@/components/forms/form-autocomplete", () => ({ FormAutocomplete: () => null }));
vi.mock("@/components/forms/form-autocomplete-avatar", () => ({ FormAutocompleteAvatar: () => null }));
vi.mock("@/components/shared/code-block-accordion", () => ({ CodeBlockAccordion: () => null }));
vi.mock("../role/use-role-columns", () => ({ useRoleColumns: () => [] }));
vi.mock("../webhook/use-webhook-columns", () => ({ useWebhookColumns: () => [] }));
vi.mock("../webhook/use-webhook-delivery-columns", () => ({ useWebhookDeliveryColumns: () => [] }));
vi.mock("../../actions", () => ({
  getRoleEditorAction: () =>
    Promise.resolve({ ok: true, data: { role: ROLE, types: [], canEdit: true, canDelete: true, schemaRevision: 1 } }),
  getWebhookEventOptionsAction: () => Promise.resolve({ ok: true, data: [] }),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => ({
  getRecordModelAction: () => Promise.resolve({ ok: true, data: { types: [], revision: 1 } }),
}));

import { AgentRunnersCard } from "@/components/agent-runners/agent-runners-card";
import { RolesPageView } from "../role/roles-page-view";
import { WebhookDeliveriesPageView } from "../webhook/webhook-deliveries-page-view";
import { WebhookModalStore } from "../webhook/webhook-modal.store";
import { WebhooksPageView } from "../webhook/webhooks-page-view";

const DAY = new Date("2026-10-01T08:00:00.000Z");
const ROLE = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Sales",
  description: "Sells",
  isSystemRole: false,
  hasUsersAssigned: false,
  createdAt: DAY,
  updatedAt: DAY,
  permissions: [],
  recordGrants: [],
};
const WEBHOOK = {
  id: "00000000-0000-4000-8000-000000000002",
  url: "https://hooks.example.com/orders",
  description: null,
  events: ["wiki.page.created"],
  secret: null,
  headers: null,
  bodyTemplate: null,
  enabled: true,
  pausedReason: null,
  createdAt: DAY,
  updatedAt: DAY,
};
const DELIVERY = {
  id: "00000000-0000-4000-8000-000000000003",
  url: "https://hooks.example.com/orders",
  event: "record.created",
  requestBody: { id: "1" },
  nextAttemptAt: null,
  statusCode: 500,
  responseMessage: null,
  success: false,
  status: WebhookDeliveryStatus.failed,
  deliveredAt: null,
  createdAt: DAY,
};

const WINDOWS: { name: string; page: () => ReactElement; opener: string; field?: string; saved?: string }[] = [
  {
    name: "a webhook delivery",
    page: () => createElement(WebhookDeliveriesPageView, { initialDeliveries: { items: [DELIVERY] } as never }),
    opener: DELIVERY.id,
  },
  {
    name: "a webhook",
    page: () => createElement(WebhooksPageView, { initialWebhooks: { items: [WEBHOOK] } as never }),
    opener: WEBHOOK.id,
    field: "webhook-modal-url",
    saved: WEBHOOK.url,
  },
  {
    name: "a role",
    page: () => createElement(RolesPageView, { initialRoles: { items: [ROLE] } as never }),
    opener: ROLE.id,
    field: "name",
    saved: ROLE.name,
  },
  {
    name: "a new computer",
    page: () => createElement(AgentRunnersCard, { runners: [] }),
    opener: "agent-runners-add",
    field: "agent-runner-name",
    saved: "",
  },
];

let visit: WorkspaceVisit;

function list(items: Item[]) {
  return {
    canManage: true,
    dataRequest: { status: "ready" },
    items,
    pagination: { page: 1, pageSize: 25, total: items.length, totalPages: 1 },
    setItems: vi.fn(),
    viewMode: ViewMode.table,
  };
}

const field = (id: string) => document.getElementById(id) as HTMLInputElement | null;
const shownWindow = () => document.querySelector("[role='dialog']");

async function press(id: string) {
  await act(async () => {
    document.getElementById(id)?.click();
    await Promise.resolve();
  });
}

function write(id: string, text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(id), text);
    field(id)?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  visit = new WorkspaceVisit((rootStore) => ({
    navigationGuard: new NavigationGuardController(),
    localeStore: { getTranslation: (key: string) => key },
    intlStore: { formatDescriptiveShortDateTime: () => "" },
    userStore: { user: { id: "me", role: { isSystemRole: true } }, can: () => true, canAccess: () => true },
    agentRunnersStore: list([]),
    rolesStore: list([ROLE]),
    webhookDeliveriesStore: list([DELIVERY]),
    webhooksStore: list([WEBHOOK]),
    webhookModalStore: new WebhookModalStore(rootStore),
  }));
});

afterEach(() => visit.end());

describe.each(WINDOWS)("the window of $name", ({ page, opener, field: input, saved }) => {
  it("is closed when somebody comes back to its page, and opens as it was saved", async () => {
    await visit.open("/settings", page());
    expect(shownWindow()).toBeNull();
    await press(opener);
    expect(shownWindow()).not.toBeNull();
    if (input) {
      write(input, "Something not saved");
      expect(field(input)?.value).toBe("Something not saved");
    }

    await visit.leave();
    expect(shownWindow()).toBeNull();
    expect(visit.openWindows).toEqual([]);

    await visit.open("/settings", page());
    expect(shownWindow()).toBeNull();
    await press(opener);
    expect(shownWindow()).not.toBeNull();
    if (input) expect(field(input)?.value).toBe(saved);
  });

  it("leaves nothing behind once its page is left", async () => {
    const before = [...visit.windows];
    await visit.open("/settings", page());
    await press(opener);
    expect(visit.openWindows).toHaveLength(1);

    await visit.leave();
    expect([...visit.windows]).toEqual(before);
  });
});
