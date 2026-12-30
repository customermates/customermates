import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { RootStore } from "@/core/stores/root.store";
import type { SubscriptionList } from "@/features/planner/calendar-subscription.schema";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  rootStore: {} as Record<string, unknown>,
  manage: vi.fn(),
  read: vi.fn(),
  toastSuccess: vi.fn(),
  report: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: harness.toastSuccess } }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => harness.rootStore }));
vi.mock("@/core/errors/report-application-error", () => ({
  runUserAction: (action: () => unknown) => void action(),
  captureApplicationError: harness.report,
}));
vi.mock("@/components/records/record-value", () => ({
  useRecordValueFormat: () => ({ date: (value: Date) => value.toISOString().slice(0, 10) }),
}));
vi.mock("@/components/shared/copyable-code", () => ({ CopyableCode: ({ value }: { value: string }) => value }));
vi.mock("../../actions", () => ({
  calendarSubscriptionsAction: harness.manage,
  exportPlannerAction: vi.fn(),
  getCalendarSubscriptionsAction: harness.read,
}));
vi.mock("../planner-side-panel", () => ({
  PlannerSidePanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { DeleteConfirmationModal } from "@/components/modal/delete-confirmation-modal";
import { DeleteConfirmationModalStore } from "@/components/modal/delete-confirmation-modal.store";
import { PlannerSubscriptionsPanel } from "../planner-subscriptions-panel";

const FIRST = { id: "first", createdAt: "2026-11-02T09:00:00.000Z" };
const SECOND = { id: "second", createdAt: "2026-11-09T09:00:00.000Z" };

let host: HTMLDivElement;
let root: Root;

function answer(...subscriptions: (typeof FIRST)[]) {
  return { ok: true, data: { subscriptions } as unknown as SubscriptionList };
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)));
const bins = () => [...host.querySelectorAll<HTMLElement>('[aria-label="Planner.revokeSubscription"]')];
const createButton = () =>
  [...host.querySelectorAll("button")].find((button) => button.textContent === "Planner.createSubscription");
const dialog = () => document.querySelector('[data-slot="confirm-dialog"]');
const press = async (element: HTMLElement | null | undefined) => {
  act(() => {
    element?.focus();
    element?.click();
  });
  await settle();
};

async function open() {
  act(() =>
    root.render(
      <>
        <PlannerSubscriptionsPanel
          config={{ sources: [], calendarIds: [], timeZone: "UTC", mode: "month" }}
          personalAvailable={false}
          truncated={false}
          window={{ from: "2026-11-01", to: "2026-12-01" } as never}
          onClose={vi.fn()}
        />

        <DeleteConfirmationModal />
      </>,
    ),
  );
  await settle();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  harness.rootStore = {
    localeStore: { getTranslation: (key: string) => key },
    registerModalStore: vi.fn(),
    syncOpenModal: vi.fn(),
    navigationGuard: { register: vi.fn(), unregister: vi.fn() },
  };
  harness.rootStore.deleteConfirmationModalStore = new DeleteConfirmationModalStore(
    harness.rootStore as unknown as RootStore,
  );
  harness.manage.mockReset();
  harness.read.mockReset().mockResolvedValue(answer(FIRST, SECOND));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("says what could not be loaded and tries again", async () => {
  harness.read.mockRejectedValueOnce(new Error("offline"));
  await open();
  const notice = host.querySelector('[role="alert"]');
  expect(notice?.textContent).toContain("Planner.subscriptionsLoadFailed");
  expect(harness.report).toHaveBeenCalledOnce();

  await press(notice?.querySelector("button"));
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(bins()).toHaveLength(2);
});

it("names the bin beside an address when the pointer rests on it", async () => {
  await open();
  act(() => {
    bins()[0]?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
  });
  await settle();

  expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("Planner.revokeSubscription");
});

describe("revoking the address of a calendar", () => {
  it("asks first, names the day of the address and gives the keyboard back when nothing is revoked", async () => {
    await open();
    await press(bins()[0]);

    expect(harness.manage).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("Planner.revokeConfirmDescription:2026-11-02");

    await press(document.getElementById("confirm-delete-cancel"));
    expect(dialog()).toBeNull();
    expect(harness.manage).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(bins()[0]);
  });

  it("revokes once it is confirmed and moves the keyboard to the next address, then to the button for a new one", async () => {
    await open();
    harness.manage.mockResolvedValueOnce(answer(SECOND));
    await press(bins()[0]);
    await press(document.getElementById("confirm-delete"));

    expect(harness.manage).toHaveBeenLastCalledWith({ action: "revoke", id: "first" });
    expect(harness.toastSuccess).toHaveBeenCalledOnce();
    expect(bins()).toHaveLength(1);
    expect(document.activeElement).toBe(bins()[0]);

    harness.manage.mockResolvedValueOnce(answer());
    await press(bins()[0]);
    await press(document.getElementById("confirm-delete"));
    expect(bins()).toHaveLength(0);
    expect(document.activeElement).toBe(createButton());
  });
});
