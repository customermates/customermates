import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { WidgetModalStore } from "../widget-modal.store";

import { observable, runInAction } from "mobx";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  passThrough: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/modal/app-modal", () => ({
  AppModal: harness.passThrough,
  AppModalTitle: harness.passThrough,
}));
vi.mock("@/components/forms/form-context", () => ({ AppForm: harness.passThrough }));
vi.mock("@/components/forms/form-input", () => ({ FormInput: () => null }));
vi.mock("@/components/forms/form-switch", () => ({ FormSwitch: () => null }));
vi.mock("@/components/forms/unsaved-changes-bar", () => ({ UnsavedChangesBar: () => null }));
vi.mock("@/components/modal/hooks/use-delete-confirmation", () => ({
  useDeleteConfirmation: () => ({ showTrashConfirmation: vi.fn() }),
}));
vi.mock("@/app/components/agent-chat/record-ai-action", () => ({ useRecordAiAction: () => null }));
vi.mock("../../actions", () => ({}));
vi.mock("../record-activity-widget-editor", () => ({ RecordActivityWidgetEditor: () => null }));
vi.mock("../record-calendar-widget-editor", () => ({ RecordCalendarWidgetEditor: () => null }));
vi.mock("../record-widget-editor", () => ({ RecordWidgetEditor: () => null }));
vi.mock("../widget-display-type-picker", () => ({ WidgetDisplayTypePicker: () => null }));
vi.mock("../widget-starter-picker", () => ({ WidgetStarterPicker: () => null }));
vi.mock("../record-map-widget-editor", () => ({
  RecordMapWidgetEditor: () => (
    <section id="widget-config-filters">
      <input id="first-filter" />
    </section>
  ),
}));

import { WidgetModal } from "../widget-modal";

let host: HTMLDivElement;
let root: Root;
let store: { isHydrating: boolean };

const field = (id: string) => document.getElementById(id);
const nextFrame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  store = observable({
    canManage: true,
    companyWideWidgets: [],
    creationStep: "configure",
    expandedSection: "filters",
    form: { id: "widget", kind: "map", name: "Customers" },
    isDisabled: false,
    isHydrating: true,
    isOpen: true,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <>
        <button id="opener" type="button" />

        <input id="elsewhere" />

        <WidgetModal store={store as unknown as WidgetModalStore} />
      </>,
    ),
  );
  act(() => field("opener")?.focus());
  await nextFrame();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const loaded = async () => {
  act(() =>
    runInAction(() => {
      store.isHydrating = false;
    }),
  );
  await nextFrame();
};

it("puts the cursor into the filters once the widget is loaded", async () => {
  await loaded();
  expect(document.activeElement).toBe(field("first-filter"));
});

it("leaves the cursor in the field somebody has gone to while the widget was loading", async () => {
  act(() => field("elsewhere")?.focus());
  await loaded();
  expect(document.activeElement).toBe(field("elsewhere"));
});
