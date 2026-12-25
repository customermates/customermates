import type { RootStore } from "@/core/stores/root.store";
import type { AutomationListItemDto } from "@/features/automation-rules/automations-list.schema";
import type { PrismaClient } from "@/generated/prisma";

import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ getAutomationsListAction: vi.fn() }));
const rows = vi.hoisted(() => ({ toggleAutomation: vi.fn() }));
const toasts = vi.hoisted(() => ({ toastZodErrorTree: vi.fn() }));

vi.mock("../actions", () => actions);
vi.mock("../components/automation-row-actions", () => rows);
vi.mock("@/core/utils/toast-zod-error-tree", () => toasts);
vi.mock("@/app/actions", () => ({
  bulkDeleteEntitiesAction: vi.fn(),
  bulkUpdateCustomFieldValuesAction: vi.fn(),
  getCustomColumnsByEntityTypeAction: vi.fn(),
  updateEntityCustomFieldValueAction: vi.fn(),
  upsertP13nAction: vi.fn(),
}));

import { seedSolutionAutomationList } from "@/prisma/seeds/solutions/solution-extras";
import { SOLUTION_WORKSPACES } from "@/prisma/seeds/solutions/solution-workspaces";

import { AutomationsStore } from "../components/automations.store";

function makeStore() {
  return new AutomationsStore({
    localeStore: { getTranslation: (key: string) => key },
    userStore: { user: { id: "owner" }, can: () => true, canManage: () => true },
  } as unknown as RootStore);
}

const PAGE = { page: 1, pageSize: 25 as const, total: 0, totalPages: 1 };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("the automations list store", () => {
  it("remembers that the server cut the list short, and forgets it when the next result is complete", () => {
    const store = makeStore();
    expect(store.truncated).toBe(false);

    store.setItems({ items: [], pagination: PAGE, truncated: true });
    expect(store.truncated).toBe(true);

    store.setItems({ items: [], pagination: PAGE });
    expect(store.truncated).toBe(false);

    store.setItems({ items: [], pagination: PAGE, truncated: false });
    expect(store.truncated).toBe(false);
  });

  it("reads the count of automations the server left out", () => {
    const store = makeStore();

    store.setItems({ items: [], pagination: PAGE, notShown: { rules: 0, routines: 3 } });
    expect(store.truncated).toBe(true);

    store.setItems({ items: [], pagination: PAGE, notShown: { rules: 0, routines: 0 } });
    expect(store.truncated).toBe(false);
  });

  it("takes the flag from a refresh as well as from the first load", async () => {
    actions.getAutomationsListAction.mockResolvedValue({
      ok: true,
      data: { items: [], pagination: PAGE, truncated: true },
    });
    const store = makeStore();
    store.setItems({ items: [], pagination: PAGE });

    await store.refresh();

    expect(store.truncated).toBe(true);
  });

  it("has every column the saved list of the demo names", async () => {
    const upsert = vi.fn();
    await seedSolutionAutomationList({ p13n: { upsert } } as unknown as PrismaClient, SOLUTION_WORKSPACES[0]);
    const { columnWidths, hiddenColumns } = upsert.mock.calls[0][0].create;

    expect(makeStore().columnsDefinition.map(({ uid }) => uid)).toEqual(
      expect.arrayContaining([...Object.keys(columnWidths), ...hiddenColumns]),
    );
  });
});

describe("switching an automation on and off", () => {
  const rule = { id: "rule", kind: "rule", enabled: true, ownerUserId: "owner" } as AutomationListItemDto;

  it("saves one change of a row at a time and loads the list again", async () => {
    let answer: (result: { ok: true }) => void = () => {};
    rows.toggleAutomation.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    actions.getAutomationsListAction.mockResolvedValue({ ok: true, data: { items: [], pagination: PAGE } });
    const store = makeStore();
    store.setItems({ items: [rule], pagination: PAGE });

    const saving = store.toggle(rule, false);
    expect(store.pending.has(rule.id)).toBe(true);
    await store.toggle(rule, false);
    expect(rows.toggleAutomation).toHaveBeenCalledTimes(1);
    expect(rows.toggleAutomation).toHaveBeenCalledWith(rule, false, { userId: "owner" });

    answer({ ok: true });
    await saving;
    expect(actions.getAutomationsListAction).toHaveBeenCalledTimes(1);
    expect(store.pending.has(rule.id)).toBe(false);
  });

  it("shows what was saved until the list is loaded again, also when another row was switched right after it", async () => {
    const other: AutomationListItemDto = { ...rule, id: "other" };
    const lists: (() => void)[] = [];
    const items = [rule, other].map((item) => ({ ...item, enabled: false }));
    rows.toggleAutomation.mockResolvedValue({ ok: true });
    actions.getAutomationsListAction.mockImplementation(
      () => new Promise((resolve) => lists.push(() => resolve({ ok: true, data: { items, pagination: PAGE } }))),
    );
    const store = makeStore();
    store.setItems({ items: [rule, other], pagination: PAGE });

    const switching = [store.toggle(rule, false), store.toggle(other, false)];
    await vi.waitFor(() => expect(lists).toHaveLength(2));
    lists[0]();
    await switching[0];
    expect([...store.pending]).toEqual([other.id]);
    expect(store.items.find(({ id }) => id === rule.id)?.enabled).toBe(false);

    lists[1]();
    await switching[1];
    expect(store.items.map(({ enabled }) => enabled)).toEqual([false, false]);
  });

  it.each([
    ["refused", () => Promise.resolve({ ok: false, error: { errors: ["no"] } }), undefined],
    ["lost", () => Promise.reject(new Error("offline")), "offline"],
  ])("lets the row be pressed again after a change was %s", async (_, outcome, thrown) => {
    rows.toggleAutomation.mockImplementation(outcome);
    actions.getAutomationsListAction.mockResolvedValue({ ok: true, data: { items: [rule], pagination: PAGE } });
    const store = makeStore();
    store.setItems({ items: [rule], pagination: PAGE });

    const saving = store.toggle(rule, false);
    if (thrown) await expect(saving).rejects.toThrow(thrown);
    else {
      await saving;
      expect(toasts.toastZodErrorTree).toHaveBeenCalledWith({ errors: ["no"] });
    }
    expect(store.pending.has(rule.id)).toBe(false);
  });
});
