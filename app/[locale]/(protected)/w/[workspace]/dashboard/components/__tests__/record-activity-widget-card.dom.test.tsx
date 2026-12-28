import type { Root } from "react-dom/client";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ACTIVITY_KINDS } from "@/features/activities/activity-kinds";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    connectedAccountsStore: {
      dataRequest: { status: "ready" },
      ensureLoaded: () => Promise.resolve(),
      isReady: true,
      items: [],
    },
  }),
}));
const timeline = vi.hoisted(() => ({ loaded: true }));
vi.mock("@/components/activities/use-record-activities", () => ({
  useRecordActivities: () => ({
    available: [...ACTIVITY_KINDS],
    error: false,
    hasMore: false,
    items: timeline.loaded ? [{ id: "a" }, { id: "b" }] : [],
    load: vi.fn(),
    loaded: timeline.loaded,
    loading: !timeline.loaded,
  }),
}));
vi.mock("@/components/activities/activities-list", () => ({
  ActivitiesList: () => null,
  TimelineNotice: () => null,
}));

import { RecordActivityWidgetCard } from "../record-activity-widget-card";

let container: HTMLDivElement;
let root: Root;

function card(showFilters: boolean) {
  act(() =>
    root.render(
      createElement(RecordActivityWidgetCard, {
        widget: {
          id: "15000000-0000-4000-8000-000000000007",
          name: "Latest activity",
          activityQuery: { scope: { typeIds: [], records: [] }, kinds: [...ACTIVITY_KINDS], filters: [] },
          displayOptions: { showFilters },
        },
      }),
    ),
  );
  return container.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("RecordActivityWidgetCard", () => {
  it("shows and hides the activity count together with the filters, as its switch says", () => {
    const shown = card(true);
    expect(shown).toContain("Dashboard.activityWidget.activityCount:2");
    expect(shown).toContain("Dashboard.widgetEditor.tabs.filtersLabel");

    const hidden = card(false);
    expect(hidden).toContain("Latest activity");
    expect(hidden).not.toContain("Dashboard.activityWidget.activityCount");
    expect(hidden).not.toContain("Dashboard.widgetEditor.tabs.filtersLabel");
  });

  it("counts nothing while the activities are still on their way", () => {
    timeline.loaded = false;
    expect(card(true)).not.toContain("Dashboard.activityWidget.activityCount");

    timeline.loaded = true;
    expect(card(true)).toContain("Dashboard.activityWidget.activityCount:2");
  });
});
