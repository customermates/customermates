import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/i18n/locales/en.json";

const harness = vi.hoisted(() => ({
  presentation: vi.fn(),
}));
const rootStore = {
  dataViewActions: { saveDataViewStateAction: vi.fn(), selectDataViewAction: vi.fn() },
  localeStore: { getTranslation: (key: string) => key },
  recordActivityActions: { getRecordActivityPresentationAction: harness.presentation },
  recordWorkspaceStore: { subscribe: () => () => undefined },
};

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/navigation", () => ({ useWorkspaceSlug: () => "acme" }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => rootStore }));
vi.mock("@/app/components/topbar-actions-context", () => ({ useSetTopBarActions: () => undefined }));
vi.mock("@/components/data-view/data-view-toolbar", () => ({ DataViewToolbar: () => null }));
vi.mock("@/components/data-view/data-view-layout", () => ({
  DataViewLayout: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/data-view/views/data-view-views-rail", () => ({ DataViewViewsRail: () => null }));
vi.mock("@/components/data-view/header/filter-popover", () => ({ FilterPopover: () => null }));
vi.mock("@/features/messaging/activities/activities-list", () => ({
  ActivitiesList: () => null,
  TimelineEmptyState: ({ label }: { label: string }) => <p>{label}</p>,
  TimelineNotice: ({ label }: { label: string }) => <p>{label}</p>,
}));

import { ActivityPageView } from "../activity-page-view";

const presentation = (filters: unknown[] = []) => ({
  ok: true,
  data: {
    items: [],
    nextCursor: null,
    columns: [],
    filters,
    views: [],
    activeViewKey: "__all__",
    allState: {},
    p13nId: "activity",
  },
});

describe("the audit log without entries", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    harness.presentation.mockReset();
  });

  async function show(result: ReturnType<typeof presentation>) {
    harness.presentation.mockResolvedValue(result);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <ActivityPageView />
        </NextIntlClientProvider>,
      );
      await Promise.resolve();
    });
  }

  it("says what will appear here, with the shape of the log behind", async () => {
    await show(presentation());

    const page = container.querySelector('[data-page-state="empty"]');
    const shape = page?.querySelector('[data-page-state-background] [data-skeleton-kind="activity-timeline"]');
    expect(page?.querySelector("h2")?.textContent).toBe(messages.AuditLog.emptyTitle);
    expect(page?.querySelector("p")?.textContent).toBe(messages.AuditLog.emptyBody);
    expect(page?.querySelector("[data-page-state-icon]")).not.toBeNull();
    expect(shape?.hasAttribute("data-page-skeleton-empty")).toBe(true);
  });

  it("says that no entry matches while a filter is set", async () => {
    await show(presentation([{ field: "kind", operator: "in", value: ["audit"] }]));

    expect(container.querySelector("h2")?.textContent).toBe(messages.Common.emptyState.filteredTitle);
    expect(container.textContent).not.toContain(messages.AuditLog.emptyTitle);
  });
});
