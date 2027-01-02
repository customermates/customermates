import type { ScopedRecordsSheet } from "@/components/records/scoped-records-sheet";
import type { RecordWidgetDto } from "@/features/widget/record-widget.schema";
import type { ComponentProps, ReactNode } from "react";

import { observable, runInAction } from "mobx";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  getWidgetByIdAction: vi.fn(),
  root: {},
  sheet: vi.fn(),
}));

vi.mock("@/app/components/create-palette/use-open-create-list", () => ({ useOpenCreateList: () => vi.fn() }));
vi.mock("@/app/components/example-records/example-records-notice", () => ({ ExampleRecordsNotice: () => null }));
vi.mock("@/app/components/workspace-setup/unfinished-setup-notice", () => ({ UnfinishedSetupNotice: () => null }));
vi.mock("@/app/components/topbar-actions-context", () => ({ useSetTopBarActions: vi.fn() }));
vi.mock("@/components/data-view/data-view-url-sync", () => ({ connectDataViewUrlSync: () => () => undefined }));
vi.mock("@/components/data-view/views/data-view-views-rail", () => ({ DataViewViewsRail: () => null }));
vi.mock("@/components/focus/focus-target", () => ({ useFocusTarget: () => undefined }));
vi.mock("@/components/records/scoped-records-sheet", () => ({
  ScopedRecordsSheet: (props: ComponentProps<typeof ScopedRecordsSheet>) => {
    harness.sheet(props);
    return null;
  },
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.root }));
vi.mock("@/hooks/use-touch-input", () => ({ useTouchInput: () => false }));
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("next/dynamic", () => ({
  default:
    () =>
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../actions", () => ({ getWidgetByIdAction: harness.getWidgetByIdAction }));
vi.mock("../calendar-widget-month", () => ({ CalendarWidgetMonth: () => null }));
vi.mock("../record-widget-chart", () => ({ RecordWidgetChart: () => null }));
vi.mock("../widget-card", () => ({
  WidgetCard: ({ onInspect }: { onInspect: (group: null, label: null) => void }) => (
    <button type="button" onClick={() => onInspect(null, null)} />
  ),
}));
vi.mock("../widget-modal", () => ({ WidgetModal: () => null }));
vi.mock("../widget-modal.store", () => ({
  WidgetModalStore: vi.fn(function widgetModalStore(rootStore: unknown) {
    return { rootStore, availableKinds: [], connect: () => () => undefined };
  }),
}));

import { RecordMeasureSchema } from "@/features/records/record-measure.schema";

import { DashboardPageView } from "../dashboard-page-view";

const CONTACTS = "10000000-0000-4000-8000-000000000001";
const COMPANIES = "10000000-0000-4000-8000-000000000002";

const measure = (typeId: string) =>
  RecordMeasureSchema.parse({ source: { typeId }, aggregation: "count", valueFieldId: null, groupBy: null });
const widget = (typeId: string, version: number) =>
  ({
    id: "20000000-0000-4000-8000-000000000001",
    kind: "chart",
    version,
    name: "Open contacts",
    measure: measure(typeId),
    displayOptions: { displayType: "number" },
    data: null,
    status: "ready",
    groupOptions: [],
  }) as unknown as RecordWidgetDto;

let root: Root;
let widgetsStore: { items: RecordWidgetDto[] };
let changed: () => Promise<void>;

const list = () => harness.sheet.mock.lastCall?.[0] as ComponentProps<typeof ScopedRecordsSheet>;

async function readAgain(updated: RecordWidgetDto) {
  harness.getWidgetByIdAction.mockResolvedValue({ ok: true, data: updated });
  await act(async () => {
    runInAction(() => (widgetsStore.items = [updated]));
    await changed();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  widgetsStore = observable(
    {
      dataRequest: { status: "ready" },
      items: [widget(CONTACTS, 1)],
      layouts: {},
      setBreakpoint: () => undefined,
      setItems: () => undefined,
    },
    {},
    { deep: false },
  );
  harness.root = {
    registerModalStore: vi.fn(),
    unregisterModalStore: vi.fn(),
    widgetsStore,
    recordWorkspaceStore: {
      navigation: null,
      subscribe: (listener: () => Promise<void>) => {
        changed = listener;
        return () => undefined;
      },
    },
  };
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <DashboardPageView
        dashboard={{
          p13nId: "dashboard",
          items: widgetsStore.items,
          views: [],
          activeViewKey: "__all__",
          allState: {},
          viewPersistable: true,
        }}
      />,
    ),
  );
  act(() => host.querySelector("button")?.click());
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("stays the same list when a change in it reads the widget again", async () => {
  const before = list();
  expect(before).toMatchObject({ open: true, typeId: CONTACTS, title: "Open contacts" });

  await readAgain(widget(CONTACTS, 2));

  expect(list()).not.toBe(before);
  expect(list().filter).toBe(before.filter);
  expect(list().onClose).toBe(before.onClose);
});

it("becomes another list once the widget measures something else", async () => {
  const before = list();

  await readAgain(widget(COMPANIES, 2));

  expect(list().typeId).toBe(COMPANIES);
  expect(list().filter).not.toEqual(before.filter);
});
