import type { ReactElement, ReactNode } from "react";
import type { AppModalActionProps } from "@/components/modal/app-modal-action";
import type { WidgetDto } from "@/features/widget/widget.schema";

import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { createCrmPreset } from "@/features/records/crm-preset";
import { RecordActivityWidgetDtoSchema } from "@/features/widget/record-activity-widget.schema";
import { RecordWidgetDtoSchema } from "@/features/widget/record-widget.schema";
import { ChartColor, DisplayType } from "@/features/widget/widget.schema";
import { WorkspaceVisit } from "@/tests/helpers/workspace-visit";

type Editor = { settingsHeader: ReactNode };
type RecordsSheet = { actions: AppModalActionProps[]; open: boolean };

const harness = vi.hoisted(() => ({
  search: "",
  topBar: [] as unknown[],
  getRecordModelAction: vi.fn(),
  getWidgetByIdAction: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(harness.search) }));
vi.mock("next/dynamic", () => ({
  default: () =>
    function Grid({ children }: { children?: ReactNode }) {
      return children;
    },
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/components/example-records/example-records-notice", () => ({ ExampleRecordsNotice: () => null }));
vi.mock("@/app/components/workspace-setup/unfinished-setup-notice", () => ({ UnfinishedSetupNotice: () => null }));
vi.mock("@/app/components/topbar-actions-context", () => ({
  useSetTopBarActions: (actions: unknown) => harness.topBar.push(actions),
}));
vi.mock("@/app/components/agent-chat/suggested-questions", () => ({ AgentStarterActions: () => null }));
vi.mock("@/app/components/agent-chat/record-ai-action", () => ({ useRecordAiAction: () => null }));
vi.mock("@/app/components/global-search/actions", () => ({ resolveSearchReferencesAction: vi.fn() }));
vi.mock("@/components/data-view/views/data-view-views-rail", () => ({ DataViewViewsRail: () => null }));
vi.mock("@/components/data-view/data-view-url-sync", () => ({ connectDataViewUrlSync: () => () => undefined }));
vi.mock("@/components/records/record-query-filters", () => ({ RecordQueryFilters: () => null }));
vi.mock("@/components/records/scoped-records-sheet", () => ({
  ScopedRecordsSheet: ({ actions, open }: RecordsSheet) =>
    open
      ? actions.map(({ id, onClick }) =>
          createElement("button", { key: id, id: `sheet-${id}`, onClick: () => void onClick?.() }),
        )
      : null,
}));
vi.mock("../../../records/actions", () => ({ getRecordModelAction: harness.getRecordModelAction }));
vi.mock("../../actions", () => ({
  getCompanyWidgetsAction: () => Promise.resolve({ ok: true, data: { widgets: [] } }),
  getWidgetByIdAction: harness.getWidgetByIdAction,
}));
vi.mock("../record-activity-widget-card", () => ({ RecordActivityWidgetCard: () => null }));
vi.mock("../record-calendar-widget-card", () => ({ RecordCalendarWidgetCard: () => null }));
vi.mock("../record-map-widget-card", () => ({ RecordMapWidgetCard: () => null }));
vi.mock("../record-widget-card", () => ({ RecordWidgetCard: () => null }));
vi.mock("../record-widget-chart", () => ({ RecordWidgetChart: () => null }));
vi.mock("../calendar-widget-month", () => ({ CalendarWidgetMonth: () => null }));
vi.mock("../record-activity-widget-editor", () => ({
  RecordActivityWidgetEditor: ({ settingsHeader }: Editor) => settingsHeader,
}));
vi.mock("../record-calendar-widget-editor", () => ({ RecordCalendarWidgetEditor: () => null }));
vi.mock("../record-map-widget-editor", () => ({ RecordMapWidgetEditor: () => null }));
vi.mock("../record-widget-editor", () => ({ RecordWidgetEditor: ({ settingsHeader }: Editor) => settingsHeader }));

import { DashboardPageView } from "../dashboard-page-view";
import { WIDGET_INTERACTIVE_SELECTOR } from "../widget-interaction";

const MODEL = createCrmPreset("6487f9fb-7b10-439a-b783-9d3da8184b14");
const RECORD_TYPES = {
  schemaRevision: MODEL.revision,
  canManageSchema: true,
  total: MODEL.types.length,
  types: MODEL.types
    .filter((type) => !type.embedded)
    .map((type) => ({ ...type, fieldCount: 3, recordCount: 0, permittedActions: ["readAll" as const] })),
};
const COMMON = {
  companyId: "company",
  userId: "member",
  layout: null,
  viewId: null,
  isTemplate: false,
  createdAt: new Date("2026-10-01T08:00:00.000Z"),
  updatedAt: new Date("2026-10-01T08:00:00.000Z"),
};
const CHART = RecordWidgetDtoSchema.parse({
  ...COMMON,
  id: "00000000-0000-4000-8000-000000000001",
  kind: "chart",
  name: "Open deals",
  version: 2,
  measure: {
    source: { typeId: MODEL.types[0].id, filters: [], relationships: [] },
    aggregation: "count",
    valueFieldId: null,
    groupBy: null,
    groupLimit: 100,
  },
  displayOptions: {
    barColors: [ChartColor.primary1],
    displayType: DisplayType.verticalBarChart,
    reverseXAxis: false,
    reverseYAxis: false,
    useGroupColors: true,
    showLegend: true,
    showFilters: true,
  },
  data: null,
  status: "unavailable",
  groupOptions: [],
});
const ACTIVITY = RecordActivityWidgetDtoSchema.parse({
  ...COMMON,
  id: "00000000-0000-4000-8000-000000000002",
  kind: "activityTimeline",
  name: "What happened",
  version: 1,
  activityQuery: { scope: { typeIds: [], records: [] }, kinds: ["audit"], filters: [] },
  displayOptions: { showFilters: true },
  schemaRevision: MODEL.revision,
  data: null,
  status: "unavailable",
});
const WIDGETS: WidgetDto[] = [CHART, ACTIVITY];

const card = ({ id }: WidgetDto) => document.querySelector(`[data-focus-target="widget:${id}"]`);
const pencil = (widget: WidgetDto) => card(widget)?.querySelector(`${WIDGET_INTERACTIVE_SELECTOR} button`);
const shownWindow = () => document.querySelector("[role='dialog']");
const nameField = () => document.getElementById("name") as HTMLInputElement | null;

const OPENERS: { name: string; widget: WidgetDto; open: () => Promise<void> }[] = [
  { name: "the pencil on a chart", widget: CHART, open: () => press(pencil(CHART)) },
  {
    name: "the data of a chart",
    widget: CHART,
    open: async () => {
      await press(card(CHART)?.querySelector("[data-slot='widget-card-open']"));
      await press(document.getElementById("sheet-edit-widget"));
    },
  },
  {
    name: "a card without data of its own",
    widget: ACTIVITY,
    open: async () => {
      const at = { bubbles: true, clientX: 40, clientY: 40 };
      await act(async () => {
        card(ACTIVITY)?.dispatchEvent(new MouseEvent("pointerdown", at));
        document.dispatchEvent(new MouseEvent("pointerup", at));
        await Promise.resolve();
      });
    },
  },
];

let visit: WorkspaceVisit;

async function press(element: Element | null | undefined) {
  if (!element) throw new Error("Expected something to press");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
}

function write(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(nameField(), text);
    nameField()?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function dashboard(): ReactElement {
  return createElement(DashboardPageView, {
    dashboard: {
      p13nId: "dashboard",
      items: WIDGETS,
      views: [],
      activeViewKey: "__all__",
      allState: {},
      viewPersistable: true,
    },
    recordTypes: RECORD_TYPES,
  });
}

beforeEach(() => {
  harness.search = "";
  harness.topBar = [];
  harness.getRecordModelAction.mockReset().mockResolvedValue({ ok: true, data: MODEL });
  harness.getWidgetByIdAction
    .mockReset()
    .mockImplementation(({ id }: { id: string }) =>
      Promise.resolve({ ok: true, data: WIDGETS.find((widget) => widget.id === id) }),
    );
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  visit = new WorkspaceVisit(() => ({
    agentChatEnabled: false,
    navigationGuard: new NavigationGuardController(),
    localeStore: { getTranslation: (key: string) => key },
    recordWorkspaceStore: { navigation: null, subscribe: () => () => undefined },
    userStore: { can: () => true, canAccess: () => true },
    widgetsStore: {
      activeViewKey: "__all__",
      dataRequest: { status: "ready" },
      isActiveViewShared: false,
      items: WIDGETS,
      layouts: {},
      onLayoutChange: vi.fn(),
      refreshQuery: vi.fn(),
      setBreakpoint: vi.fn(),
      setItems: vi.fn(),
    },
  }));
});

afterEach(() => {
  visit.end();
  vi.useRealTimers();
});

describe("the window of a widget", () => {
  it.each(OPENERS)("opened from $name is closed on the way back and shows what was saved", async ({ open, widget }) => {
    await visit.open("/dashboard", dashboard());
    expect(shownWindow()).toBeNull();
    await open();
    expect(nameField()?.value).toBe(widget.name);
    write("Something not saved");
    expect(nameField()?.value).toBe("Something not saved");

    await visit.leave();
    expect(shownWindow()).toBeNull();
    expect(visit.openWindows).toEqual([]);

    await visit.open("/dashboard", dashboard());
    expect(shownWindow()).toBeNull();
    await open();
    expect(nameField()?.value).toBe(widget.name);
  });

  it("offers one button for each thing a card can open, and returns to the pencil of a card without data", async () => {
    await visit.open("/dashboard", dashboard());
    const names = (widget: WidgetDto) =>
      [...(card(widget)?.querySelectorAll("button") ?? [])].map((button) => button.getAttribute("aria-label"));

    expect(names(CHART)).toEqual(["RecordWidgets.dataTitle", "Dashboard.widgetEditor.editTitle"]);
    expect(names(ACTIVITY)).toEqual(["Dashboard.widgetEditor.editTitle"]);

    const at = { bubbles: true, clientX: 40, clientY: 40 };
    let focused: Element | null = null;
    harness.getWidgetByIdAction.mockImplementation(() => {
      focused = document.activeElement;
      return Promise.resolve({ ok: true, data: ACTIVITY });
    });
    await act(async () => {
      card(ACTIVITY)?.dispatchEvent(new MouseEvent("pointerdown", at));
      document.dispatchEvent(new MouseEvent("pointerup", at));
      await Promise.resolve();
    });
    expect(focused).toBe(pencil(ACTIVITY));
  });

  it("opens from a link to a widget, and loads the lists it offers", async () => {
    vi.useFakeTimers();
    harness.search = `focus=widget:${CHART.id}`;
    await visit.open("/dashboard", dashboard());

    expect(nameField()?.value).toBe(CHART.name);
    expect(harness.getRecordModelAction).toHaveBeenCalledOnce();
  });

  it("starts a new widget with the choice of its kind, also after one was begun and left", async () => {
    await visit.open("/dashboard", dashboard());
    await act(async () => {
      (harness.topBar.at(-1) as ReactElement<{ onClick: () => void }>).props.onClick();
      await Promise.resolve();
    });
    await press(document.getElementById("widget-kind-activityTimeline"));
    write("Something not saved");

    await visit.leave();
    await visit.open("/dashboard", dashboard());
    expect(shownWindow()).toBeNull();
    await act(async () => {
      (harness.topBar.at(-1) as ReactElement<{ onClick: () => void }>).props.onClick();
      await Promise.resolve();
    });
    expect(document.getElementById("widget-kind-activityTimeline")).not.toBeNull();
    expect(nameField()).toBeNull();
  });

  it("can be asked for from the first moment on when somebody comes back", async () => {
    await visit.open("/dashboard", dashboard());
    await visit.leave();
    harness.topBar = [];
    await visit.open("/dashboard", dashboard());

    expect(harness.topBar[0]).not.toBeNull();
  });

  it("leaves nothing behind once its page is left", async () => {
    await visit.open("/dashboard", dashboard());
    await press(pencil(CHART));
    expect(visit.openWindows).toHaveLength(1);

    await visit.leave();
    expect(visit.windows.size).toBe(0);
  });
});
