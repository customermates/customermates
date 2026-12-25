import type { Root } from "react-dom/client";
import type { ExampleRecordsNotice as Notice } from "@/ee/workspace-setup/example-record.schema";
import type { DeleteConfirmationData } from "@/components/modal/delete-confirmation-modal.store";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listeners: new Set<() => Promise<void>>(),
  recordWorkspaceStore: { hasInvalidated: false, subscribe: vi.fn(), invalidate: vi.fn() },
  confirmation: { onInitOrRefresh: vi.fn(), open: vi.fn(), close: vi.fn() },
  read: vi.fn(),
  remove: vi.fn(),
  toastZodErrorTree: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).map(String).join("|")})` : key,
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    recordWorkspaceStore: mocks.recordWorkspaceStore,
    deleteConfirmationModalStore: mocks.confirmation,
  }),
}));
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: mocks.toastZodErrorTree }));
vi.mock("../actions", () => ({
  getExampleRecordsNoticeAction: mocks.read,
  removeExampleRecordsAction: mocks.remove,
}));

import { ExampleRecordsNotice } from "../example-records-notice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BATCH_ID = "11111111-1111-4111-8111-111111111111";
const answer = (data: Notice | null) => mocks.read.mockResolvedValue({ ok: true, data });
const onChanged = vi.fn();

let container: HTMLDivElement;
let root: Root;

const render = (initial: Notice | null) =>
  act(async () => {
    root.render(
      <div id="scroll-container">
        <a href="/next">next</a>

        <ExampleRecordsNotice initial={initial} onChanged={onChanged} />
      </div>,
    );
    await Promise.resolve();
  });
const line = () => container.querySelector("[data-example-records]");
const confirmation = () => mocks.confirmation.onInitOrRefresh.mock.calls[0][0] as DeleteConfirmationData;
const askToRemove = () => act(() => line()?.querySelector("button")?.click());

async function recordsChanged() {
  await act(async () => {
    await Promise.all([...mocks.listeners].map((listener) => listener()));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listeners.clear();
  mocks.recordWorkspaceStore.hasInvalidated = false;
  mocks.recordWorkspaceStore.subscribe.mockImplementation((listener: () => Promise<void>) => {
    mocks.listeners.add(listener);
    return () => mocks.listeners.delete(listener);
  });
  mocks.recordWorkspaceStore.invalidate.mockImplementation(recordsChanged);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("example records notice", () => {
  it("arrives with the page and says how many examples can go", () => {
    const html = renderToString(<ExampleRecordsNotice initial={{ removable: 26 }} />);
    expect(html).toContain("ExampleRecords.notice(26)");
    expect(html).toContain('role="status"');
    expect(renderToString(<ExampleRecordsNotice initial={{ removable: 0 }} />)).toBe("");
    expect(renderToString(<ExampleRecordsNotice initial={null} />)).toBe("");
  });

  it("asks nothing of the server in a workspace without examples", async () => {
    mocks.recordWorkspaceStore.hasInvalidated = true;
    await render(null);
    expect(mocks.listeners.size).toBe(0);
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("appears with the first own record and follows later changes", async () => {
    await render({ removable: 0 });
    expect(line()).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();

    answer({ removable: 26 });
    await recordsChanged();
    expect(line()?.textContent).toContain("ExampleRecords.notice(26)");
    expect(onChanged).toHaveBeenCalledOnce();

    await recordsChanged();
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("checks a page from the browser's history again once records changed", async () => {
    mocks.recordWorkspaceStore.hasInvalidated = true;
    answer(null);
    await render({ removable: 26 });
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(line()).toBeNull();
  });

  it("asks before it removes, then refreshes the page and offers the way back", async () => {
    await render({ removable: 26 });
    askToRemove();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.confirmation.open).toHaveBeenCalledOnce();
    expect(confirmation()).toMatchObject({
      title: "ExampleRecords.confirmTitle",
      message: "ExampleRecords.confirmMessage(26)",
      confirmLabel: "ExampleRecords.remove",
    });

    mocks.remove.mockResolvedValue({ ok: true, data: { removed: 25, trashBatchId: BATCH_ID } });
    answer(null);
    expect(await confirmation().onConfirm()).toEqual({
      trashBatchId: BATCH_ID,
      message: "ExampleRecords.removed(25)",
    });
    expect(line()).toBeNull();
    expect(onChanged).toHaveBeenCalledOnce();
    expect(confirmation().focusAfterConfirm?.()).toBe(true);
    expect(document.activeElement?.textContent).toBe("next");
  });

  it("closes without a success message when somebody else was faster", async () => {
    await render({ removable: 26 });
    askToRemove();
    mocks.remove.mockResolvedValue({ ok: true, data: { removed: 0 } });
    answer(null);
    expect(await confirmation().onConfirm()).toBe(false);
    expect(mocks.confirmation.close).toHaveBeenCalledOnce();
    expect(line()).toBeNull();
  });

  it("keeps the question open and names the reason when the removal fails", async () => {
    await render({ removable: 26 });
    askToRemove();
    const error = { errors: ["Records are being changed."] };
    mocks.remove.mockResolvedValue({ ok: false, error });
    expect(await confirmation().onConfirm()).toBe(false);
    expect(mocks.toastZodErrorTree).toHaveBeenCalledExactlyOnceWith(error);
    expect(mocks.confirmation.close).not.toHaveBeenCalled();
    expect(line()).not.toBeNull();
  });
});
