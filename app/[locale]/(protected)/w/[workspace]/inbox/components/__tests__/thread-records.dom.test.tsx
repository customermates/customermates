import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ readThreadRecordsAction: vi.fn(), mutateThreadRecordsAction: vi.fn() }));
const search = vi.hoisted(() => ({ globalSearchAction: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/core/stores/root-store.provider", () => {
  const rootStore = { userStore: { user: { id: "user" } } };
  return { useRootStore: () => rootStore };
});
vi.mock("../../actions", () => actions);
vi.mock("@/app/components/global-search/actions", () => search);
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-relationship-editor", () => ({
  RECORD_LINK_FRAME_CLASS: "",
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-inline-field", () => ({
  focusFirstControl: vi.fn(),
}));

import { TooltipProvider } from "@/components/ui/tooltip";

import { ThreadRecords } from "../thread-records";

const RECORD = {
  ref: { typeId: "person", recordId: "ada" },
  title: "Ada Example",
  typeLabel: "Person",
  icon: null,
  pictureUrl: null,
  canUnlink: true,
};

let host: HTMLDivElement;
let root: Root;

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
  actions.readThreadRecordsAction.mockResolvedValue({ ok: true, data: { canManage: true, records: [RECORD] } });
  actions.mutateThreadRecordsAction.mockReturnValue(new Promise(() => {}));
  search.globalSearchAction.mockResolvedValue({ ok: true, data: { results: [] } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <TooltipProvider>
        <ThreadRecords threadId="thread" />
      </TooltipProvider>,
    ),
  );
  await settle();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("keeps the cursor in the search while a record is being linked or removed", async () => {
  act(() => host.querySelector<HTMLElement>('[aria-label="Inbox.participants.linkRecord"]')?.click());
  await settle();
  const field = document.querySelector<HTMLInputElement>("[cmdk-input]");
  expect([field?.disabled, field?.readOnly]).toEqual([false, false]);

  act(() => host.querySelector<HTMLElement>('[aria-label="Inbox.participants.unlinkRecordNamed"]')?.click());
  await settle();
  expect(actions.mutateThreadRecordsAction).toHaveBeenCalledOnce();
  expect([field?.disabled, field?.readOnly]).toEqual([false, true]);
});
