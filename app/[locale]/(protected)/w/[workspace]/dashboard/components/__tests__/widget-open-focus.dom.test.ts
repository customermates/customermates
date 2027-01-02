import type { WidgetDto } from "@/features/widget/widget.schema";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  focusedAtOpen: null as Element | null,
  dataSelection: null as { widget: { id: string }; opener: HTMLElement | null } | null,
  loadById: vi.fn(),
}));

vi.mock("@/components/data-view/views/data-view-views-rail", () => ({ DataViewViewsRail: () => null }));
vi.mock("@/components/data-view/data-view-url-sync", () => ({ connectDataViewUrlSync: () => () => undefined }));
vi.mock("mobx-react-lite", () => ({ observer: <T>(component: T) => component }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { name?: string }) => (values?.name ? `${key}:${values.name}` : key),
}));
vi.mock("next/dynamic", () => ({
  default:
    () =>
    ({ children }: { children?: ReactNode }) =>
      createElement("div", { "data-responsive-grid": true }, children),
}));
vi.mock("@/app/components/workspace-setup/unfinished-setup-notice", () => ({ UnfinishedSetupNotice: () => null }));
vi.mock("@/app/components/topbar-actions-context", () => ({ useSetTopBarActions: vi.fn() }));
vi.mock("@/app/components/agent-chat/suggested-questions", () => ({ AgentStarterActions: () => null }));
vi.mock("@/app/components/example-records/example-records-notice", () => ({ ExampleRecordsNotice: () => null }));
vi.mock("@/hooks/use-touch-input", () => ({ useTouchInput: () => false }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/record-widget-card", () => ({
  RecordWidgetCard: (widget: WidgetDto) => createElement("div", { "data-record-chart": widget.id }, widget.name),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/record-activity-widget-card", () => ({
  RecordActivityWidgetCard: ({ widget }: { widget: WidgetDto }) =>
    createElement("div", { "data-record-activity": widget.id }, widget.name),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-data-drawer", () => ({
  WidgetDataDrawer: ({ selection }: { selection: { widget: { id: string }; opener: HTMLElement | null } }) => {
    harness.dataSelection = selection;
    return null;
  },
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-modal", () => ({
  WidgetModal: () => null,
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/record-calendar-widget-card", () => ({
  RecordCalendarWidgetCard: () => null,
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/record-map-widget-card", () => ({
  RecordMapWidgetCard: () => null,
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/actions", () => ({
  readCalendarWidgetWindowAction: vi.fn(),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-modal.store", () => ({
  WidgetModalStore: vi.fn(function widgetModalStore(rootStore: unknown) {
    return {
      rootStore,
      add: vi.fn(),
      availableKinds: ["chart"],
      connect: () => () => undefined,
      loadById: (id: string) => {
        harness.focusedAtOpen = document.activeElement;
        harness.loadById(id);
      },
      setExpandedSection: vi.fn(),
    };
  }),
}));
vi.mock("@/core/stores/root-store.provider", () => {
  const widget = { id: "widget-1", name: "Total Deal Value", kind: "chart", measure: { source: { typeId: "deal" } } };
  const widgetsStore = {
    dataRequest: { status: "ready" },
    items: [widget],
    layouts: {},
    onLayoutChange: vi.fn(),
    refreshQuery: vi.fn(),
    setBreakpoint: vi.fn(),
    setItems: vi.fn(),
  };
  const windows = { registerModalStore: vi.fn(), unregisterModalStore: vi.fn() };
  return { useRootStore: () => ({ ...windows, widgetsStore, recordWorkspaceStore: { navigation: null } }) };
});

import { DashboardPageView } from "@/app/[locale]/(protected)/w/[workspace]/dashboard/components/dashboard-page-view";

let container: HTMLDivElement;
let reactRoot: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  harness.focusedAtOpen = null;
  harness.dataSelection = null;
  harness.loadById.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  reactRoot = createRoot(container);
});

afterEach(() => {
  act(() => reactRoot.unmount());
  container.remove();
  document.body.replaceChildren();
});

describe("DashboardPageView widget opening", () => {
  it("moves focus to the chart data button before a primary click opens its data, so closing it can return there", async () => {
    act(() =>
      reactRoot.render(
        createElement(DashboardPageView, {
          dashboard: {
            p13nId: "dashboard",
            items: [],
            views: [],
            activeViewKey: "__all__",
            allState: {},
            viewPersistable: true,
          },
        }),
      ),
    );
    const chart = container.querySelector<HTMLElement>(
      '[data-record-chart="widget-1"], [data-record-activity="widget-1"]',
    );
    const editButton = container.querySelector<HTMLElement>('[data-slot="widget-card-open"]');
    if (!chart || !editButton) throw new Error("Expected the widget card and its edit button");

    await act(async () => {
      chart.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 40, clientY: 40 }));
      document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 41, clientY: 41 }));
      await Promise.resolve();
    });

    expect(harness.loadById).not.toHaveBeenCalled();
    expect(harness.dataSelection?.widget.id).toBe("widget-1");
    expect(harness.dataSelection?.opener).toBe(editButton);
  });
});
