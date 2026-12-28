import type { ReactElement, ReactNode } from "react";
import type { RecordModelView } from "@/features/records/record-model.schema";
import type { AutomationBuilderStore, AutomationReplacement } from "../components/automation-builder.store";
import type { AutomationsPrefill } from "../components/automation-prefill";

import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ViewMode } from "@/core/base/base-query-builder";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";
import { noAgentRuntimes } from "@/features/automation-rules/agent-runtime-availability";
import { WorkspaceVisit } from "@/tests/helpers/workspace-visit";

type Item = { id: string };
type Palette = { blank: { onSelect: () => void }; open: boolean };

const harness = vi.hoisted(() => ({
  topBar: [] as unknown[],
  openRoutine: vi.fn(),
  previewAutomationRuleAction: vi.fn(),
  takeFromRoutine: null as ((seed: { name: string; prompt: string }) => void) | null,
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({ useSearchParams: () => null }));
vi.mock("@/i18n/navigation", () => ({ IntlLink: () => null, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/components/topbar-actions-context", () => ({
  useSetTopBarActions: (actions: unknown) => harness.topBar.push(actions),
}));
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
vi.mock("@/components/create-palette/create-palette", () => ({
  CreatePalette: ({ blank, open }: Palette) =>
    open ? createElement("button", { id: "blank", onClick: blank.onSelect }) : null,
}));
vi.mock("@/components/automations/canvas/automation-canvas", () => ({ AutomationCanvas: () => null }));
vi.mock("../components/automation-rule-step-editor", () => ({ AutomationRuleStepEditor: () => null }));
vi.mock("../components/automation-runs-pane", () => ({ AutomationRunsPane: () => null }));
vi.mock("../components/use-automation-columns", () => ({ useAutomationColumns: () => [] }));
vi.mock("../actions", () => ({ previewAutomationRuleAction: harness.previewAutomationRuleAction }));
vi.mock("../../routines/actions", () => ({}));

import { toAutomationBuilderModel } from "../components/automation-builder-model";
import { AutomationsPageView } from "../components/automations-page-view";

const DEALS = "11111111-1111-4111-8111-111111111111";
const NAME = "22222222-2222-4222-8222-111111111111";
const CLOSE = "22222222-2222-4222-8222-222222222222";
const field = (id: string, label: string, valueType: string, position: number) => ({
  id,
  typeId: DEALS,
  label,
  valueType,
  behavior: { kind: "input" },
  archived: false,
  required: false,
  options: [],
  position,
});
const MODEL = toAutomationBuilderModel({
  revision: 1,
  types: [
    {
      id: DEALS,
      label: "Deal",
      pluralLabel: "Deals",
      archived: false,
      embedded: false,
      position: 0,
      primaryFieldId: NAME,
    },
  ],
  fields: [field(NAME, "Name", "text", 0), field(CLOSE, "Closes on", "date", 1)],
  relationships: [],
} as unknown as RecordModelView);
const RULE = {
  id: "00000000-0000-4000-8000-000000000001",
  ownerUserId: "me",
  owner: null,
  name: "Sum up a new deal",
  enabled: true,
  trigger: { kind: "recordCreated", typeId: DEALS },
  conditions: [],
  effects: [{ kind: "agent", prompt: "Sum up the deal", runtime: "mate" }],
  disabledReason: null,
  nextFireAt: null,
  lastRunAt: null,
  lastRunStatus: null,
  createdAt: "2026-10-01T08:00:00.000Z",
  updatedAt: "2026-10-01T08:00:00.000Z",
};
const ITEM = { id: RULE.id, kind: "rule", name: RULE.name, enabled: true, rule: RULE, routine: null };

const shownWindow = () => document.querySelector("[role='dialog']");
const nameField = () => document.getElementById("automation-name") as HTMLInputElement | null;

const OPENERS: { name: string; saved: string; open: () => Promise<void> }[] = [
  {
    name: "a row of the list",
    saved: RULE.name,
    open: async () => {
      await press(document.getElementById(RULE.id));
      await press(document.getElementById("automation-pane-tab-settings"));
    },
  },
  {
    name: "the choice of what to begin with",
    saved: "",
    open: async () => {
      act(() => (harness.topBar.at(-1) as ReactElement<{ onAdd: () => void }>).props.onAdd());
      await press(document.getElementById("blank"));
      await press(document.querySelector("[data-automation-step-panel] button"));
    },
  },
  {
    name: "the window of a routine that is to start with an event",
    saved: "Sum up the week",
    open: () => {
      act(() => harness.takeFromRoutine?.({ name: "Sum up the week", prompt: "Sum it up" }));
      return Promise.resolve();
    },
  },
];

let visit: WorkspaceVisit;

async function press(element: Element | null) {
  if (!element) throw new Error("Expected something to press");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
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

function automations(prefill: AutomationsPrefill = null): ReactElement {
  return createElement(AutomationsPageView, {
    canCreateRoutine: true,
    cloud: false,
    composer: false,
    initial: { items: [ITEM] } as never,
    model: MODEL,
    prefill,
    runtimes: noAgentRuntimes(),
    webhooks: [],
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  harness.topBar = [];
  harness.takeFromRoutine = null;
  harness.openRoutine.mockReset();
  harness.previewAutomationRuleAction.mockReset().mockResolvedValue({ ok: true, data: null });
  visit = new WorkspaceVisit(() => ({
    navigationGuard: new NavigationGuardController(),
    localeStore: { getTranslation: (key: string) => key },
    intlStore: { formatRelativeTime: () => "" },
    userStore: { user: { id: "me", role: { isSystemRole: true } }, can: () => true, canAccess: () => true },
    automationsStore: {
      canCreate: true,
      dataRequest: { status: "ready" },
      items: [ITEM],
      pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
      refresh: vi.fn(),
      viewMode: ViewMode.table,
    },
    routineModalStore: {
      openForCreate: harness.openRoutine,
      setEventHandoff: (handoff: typeof harness.takeFromRoutine) => (harness.takeFromRoutine = handoff),
    },
  }));
});

afterEach(() => {
  visit.end();
  vi.useRealTimers();
});

describe("the window of an automation", () => {
  it.each(OPENERS)("opened from $name is closed on the way back and shows what was saved", async ({ open, saved }) => {
    await visit.open("/automations", automations());
    expect(shownWindow()).toBeNull();
    await open();
    expect(nameField()?.value).toBe(saved);
    write("Something not saved");
    expect(nameField()?.value).toBe("Something not saved");

    await visit.leave();
    expect(shownWindow()).toBeNull();
    expect(visit.openWindows).toEqual([]);

    await visit.open("/automations", automations());
    expect(shownWindow()).toBeNull();
    await open();
    expect(nameField()?.value).toBe(saved);
  });

  it("opens with the reminder a link brings along, and only with that link", async () => {
    await visit.open("/automations", automations({ kind: "remind", typeId: DEALS, fieldId: CLOSE }));
    expect(nameField()?.value).toBe("");

    await visit.leave();
    await visit.open("/automations", automations());
    expect(shownWindow()).toBeNull();
  });

  it("gives its draft to the window of a routine and takes it back", async () => {
    await visit.open("/automations", automations());
    await press(document.getElementById(RULE.id));
    const [builder] = visit.openWindows as unknown as AutomationBuilderStore[];
    act(() => builder.setStart("schedule"));
    expect(shownWindow()).toBeNull();

    const handedOver = harness.openRoutine.mock.lastCall?.[0] as {
      name: string;
      replacesEventVersion: AutomationReplacement;
    };
    expect(handedOver.name).toBe(RULE.name);
    act(() => handedOver.replacesEventVersion.reopen());
    expect(nameField()?.value).toBe(RULE.name);
  });

  it("asks for no preview any more once its page is left", async () => {
    await visit.open("/automations", automations());
    await press(document.getElementById(RULE.id));
    await visit.leave();
    await vi.runAllTimersAsync();

    expect(harness.previewAutomationRuleAction).not.toHaveBeenCalled();
  });

  it("leaves nothing behind once its page is left", async () => {
    await visit.open("/automations", automations());
    await press(document.getElementById(RULE.id));
    expect(visit.openWindows).toHaveLength(1);

    await visit.leave();
    expect(visit.windows.size).toBe(0);
    expect(harness.takeFromRoutine).toBeNull();
  });
});
