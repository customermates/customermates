import type { CellContext } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { AutomationListItemDto } from "@/features/automation-rules/automations-list.schema";
import type { AutomationsStore } from "../components/automations.store";

import { flexRender } from "@tanstack/react-table";
import { observable, runInAction } from "mobx";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const intl = vi.hoisted(() => ({
  t: (key: string, values?: { count?: number; name?: string }) =>
    values?.count !== undefined ? `${key}:${values.count}` : values?.name ? `${key}:${values.name}` : key,
  store: {
    formatRelativeTime: () => "just now",
    formatDescriptiveShortDateTime: () => "16 Nov",
    formatTime: () => "08:00",
    resolvedFormattingLanguageTag: "en",
  },
}));

vi.mock("next-intl", () => ({ useTranslations: () => intl.t }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => intl.store }));
vi.mock("@/components/chip/app-chip", () => ({
  AppChip: ({ children, variant }: { children: ReactNode; variant?: string }) => (
    <span data-chip={variant}>{children}</span>
  ),
}));
vi.mock("../components/automation-item-sentence", () => ({
  automationItemSentence: (item: { name: string }) => `sentence of ${item.name}`,
}));
vi.mock("../components/automation-item-shape", () => ({
  automationItemShape: (item: { kind: string }) =>
    item.kind === "routine"
      ? {
          start: { icon: () => null, text: "Weekdays at 08:30", schedule: true },
          steps: [{ key: "agent", icon: () => null, agent: true }],
        }
      : {
          start: { icon: () => null, text: "A deal is updated", schedule: false },
          steps: [
            { key: "condition", icon: () => null, agent: false },
            { key: "effect-0", icon: () => null, agent: false },
          ],
        },
}));

import { AutomationsTruncatedNotice } from "../components/automations-truncated-notice";
import { useAutomationColumns } from "../components/use-automation-columns";

const OWNER = "00000000-0000-4000-8000-000000000010";

function item(overrides: Partial<AutomationListItemDto> = {}): AutomationListItemDto {
  return {
    id: "20000000-0000-4000-8000-000000000001",
    kind: "rule",
    name: "Follow up",
    enabled: true,
    disabledReason: null,
    runsOn: "free",
    lastRunAt: new Date("2026-11-15T08:00:00.000Z"),
    lastRunStatus: "succeeded",
    runs30d: 14,
    ownerUserId: OWNER,
    owner: { id: OWNER, firstName: "Ben", lastName: "Fischer", avatarUrl: null, status: "active" },
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    updatedAt: new Date("2026-11-01T00:00:00.000Z"),
    rule: null,
    routine: null,
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

const MODEL = { lists: [], relationships: [] };
const allowed = () => true;
const refused = () => false;

const listStore = () => ({ pending: observable.set<string>(), toggle: vi.fn(() => Promise.resolve()) });

function Row({
  entry,
  store = listStore(),
  canToggle = allowed,
}: {
  entry: AutomationListItemDto;
  store?: ReturnType<typeof listStore>;
  canToggle?: () => boolean;
}) {
  const columns = useAutomationColumns({ model: MODEL, store: store as unknown as AutomationsStore, canToggle });
  return (
    <div>
      {columns.map((column) => (
        <div key={String(column.id)} data-column={column.id}>
          {flexRender(column.cell, { row: { original: entry } } as CellContext<AutomationListItemDto, unknown>)}
        </div>
      ))}
    </div>
  );
}

function render(props: Parameters<typeof Row>[0]) {
  act(() => root.render(<Row {...props} />));
}

const cell = (id: string) => container.querySelector(`[data-column="${id}"]`);

function switchOf(): HTMLButtonElement {
  const control = container.querySelector<HTMLButtonElement>("[data-automation-switch]");
  if (!control) throw new Error("The row has no switch");
  return control;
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

describe("automation list columns", () => {
  it("shows how it starts, its steps, what it runs on, the last run, the runs of 30 days and the owner", () => {
    render({ entry: item() });

    expect(cell("name")?.textContent).toBe("Follow up");
    expect(cell("starts")?.textContent).toBe("A deal is updated");
    expect(cell("starts")?.querySelector("[data-automation-starts]")?.getAttribute("data-automation-starts")).toBe(
      "event",
    );
    expect(cell("steps")?.querySelector("[data-automation-steps]")?.getAttribute("data-automation-steps")).toBe("2");
    expect(cell("runsOn")?.textContent).toBe("Automations.runsOn.free");
    expect(cell("runsOn")?.querySelector("[data-chip]")?.getAttribute("data-chip")).toBe("secondary");
    expect(cell("lastRunAt")?.textContent).toContain("RoutineRunStatus.succeeded");
    expect(cell("lastRunAt")?.textContent).toContain("just now");
    expect(cell("runs30d")?.textContent).toBe("Automations.runs30d:14");
    expect(cell("owner")?.textContent).toContain("Ben Fischer");
  });

  it("shows a scheduled Mate automation like any other, starting on a schedule", () => {
    render({ entry: item({ kind: "routine", runsOn: "mate", lastRunAt: null, lastRunStatus: null }) });

    expect(container.textContent).not.toContain("Automations.kind.routine");
    expect(cell("starts")?.textContent).toBe("Weekdays at 08:30");
    expect(cell("starts")?.querySelector("[data-automation-starts]")?.getAttribute("data-automation-starts")).toBe(
      "schedule",
    );
    expect(cell("steps")?.querySelector("[data-automation-steps]")?.getAttribute("data-automation-steps")).toBe("1");
    expect(cell("runsOn")?.textContent).toBe("Automations.runsOn.mate");
    expect(cell("runsOn")?.querySelector("[data-chip]")?.getAttribute("data-chip")).toBe("info");
    expect(cell("lastRunAt")?.textContent).toBe("Automations.neverRun");
  });

  it("says a rule has not run yet", () => {
    render({ entry: item({ lastRunAt: null, lastRunStatus: null }) });

    expect(cell("lastRunAt")?.textContent).toBe("Automations.neverRun");
  });

  it("switches a row off and on from the list without opening it", () => {
    const store = listStore();
    const entry = item();
    render({ entry, store });

    expect(switchOf().getAttribute("aria-checked")).toBe("true");
    act(() => switchOf().click());

    expect(store.toggle).toHaveBeenCalledWith(entry, false);
    expect(cell("enabled")?.textContent).toContain("Automations.builder.active");
  });

  it("shows a paused row with its plan note and disables the switch when not allowed", () => {
    render({ entry: item({ kind: "routine", enabled: false, disabledReason: "planPaused" }), canToggle: refused });

    expect(cell("enabled")?.textContent).toContain("Automations.builder.paused");
    expect(cell("enabled")?.textContent).toContain("RoutineModal.planPaused");
    expect(switchOf().disabled).toBe(true);
  });

  it.each([
    ["routine", "repeatedFailures", "repeatedFailures"],
    ["routine", "adminPaused", "adminPaused"],
    ["routine", "ownerUnavailable", "ownerInactive"],
    ["rule", "ownerInactive", "ownerInactive"],
    ["rule", "ownerMissing", "ownerMissing"],
    ["rule", "planPaused", "planPaused"],
  ] as const)("says under the switch why a %s was paused by %s", (kind, disabledReason, shown) => {
    render({ entry: item({ kind, enabled: false, disabledReason }) });

    expect(cell("enabled")?.querySelector("[data-automation-paused-reason]")?.textContent).toBe(
      `Automations.pausedReason.${shown}`,
    );
  });

  it.each([
    ["the person switched it off", item({ enabled: false, disabledReason: "disabledByUser" })],
    ["the owner switched it off", item({ kind: "routine", enabled: false, disabledReason: "ownerPaused" })],
    ["the reason is not known", item({ enabled: false, disabledReason: "somethingNew" })],
    ["it is on again", item({ enabled: true, disabledReason: "adminPaused" })],
  ])("names no reason when %s", (_case, entry) => {
    render({ entry });

    expect(cell("enabled")?.querySelector("[data-automation-paused-reason]")).toBeNull();
  });

  it("keeps the same switch with its focus while a change is saved, and ignores a press meanwhile", () => {
    const store = listStore();
    const entry = item();
    render({ entry, store });
    const control = switchOf();
    act(() => control.focus());

    act(() => void runInAction(() => store.pending.add(entry.id)));
    expect(control.disabled).toBe(false);
    expect(control.getAttribute("aria-disabled")).toBe("true");
    act(() => control.click());
    expect(store.toggle).not.toHaveBeenCalled();

    const paused = item({ enabled: false });
    render({ entry: paused, store });
    act(() => runInAction(() => store.pending.clear()));
    expect(switchOf()).toBe(control);
    expect(document.activeElement).toBe(control);
    expect(control.getAttribute("aria-disabled")).toBeNull();
    act(() => control.click());
    expect(store.toggle).toHaveBeenCalledWith(paused, true);
  });
});

describe("the notice above a list that was cut short", () => {
  it("says the list is not complete when the server reports it", () => {
    act(() => root.render(<AutomationsTruncatedNotice truncated />));

    const notice = container.querySelector("[data-automations-truncated]");
    expect(notice?.textContent).toContain("Automations.truncated");
    expect(notice?.querySelector('[data-slot="alert"]')).not.toBeNull();
  });

  it("stays away for a complete list", () => {
    act(() => root.render(<AutomationsTruncatedNotice truncated={false} />));

    expect(container.querySelector("[data-automations-truncated]")).toBeNull();
    expect(container.textContent).toBe("");
  });
});
