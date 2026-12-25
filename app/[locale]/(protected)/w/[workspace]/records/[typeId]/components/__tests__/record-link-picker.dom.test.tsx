import type { Root } from "react-dom/client";
import type { RecordChoice, RecordChoicesInput } from "@/features/records/get-record-choices.interactor";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ choices: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/modal/use-navigation-guard", () => ({ useNavigationGuard: () => undefined }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ recordActions: { getRecordChoicesAction: actions.choices } }),
}));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({
  getActiveUsersAction: vi.fn(),
}));
vi.mock("../../../actions", () => ({ checkAddressAction: vi.fn() }));

import { SEARCH_DEBOUNCE_MS } from "@/core/utils/debounce";
import { RecordLinkPicker } from "../record-inline-field";

const TYPE = "10000000-0000-4000-8000-000000000001";
const AUMANN = organization("20000000-0000-4000-8000-000000000001", "Aumann GmbH");
const BRANDT = organization("20000000-0000-4000-8000-000000000002", "Brandt AG");
const onToggle = vi.fn();
let root: Root;

function organization(recordId: string, name: string): RecordChoice {
  return { ref: { typeId: TYPE, recordId }, title: { state: "value", value: { kind: "text", value: name } } };
}

function input() {
  const found = document.querySelector<HTMLInputElement>("[cmdk-input]");
  if (!found) throw new Error("Expected the search input");
  return found;
}

const offered = () => [...document.querySelectorAll("[cmdk-item]")].map((option) => option.textContent);

// eslint-disable-next-line @typescript-eslint/unbound-method -- the prototype setter must bypass React's value tracker so cmdk sees the change
const setNativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set as
  | ((this: HTMLInputElement, value: string) => void)
  | undefined;

function type(value: string) {
  act(() => {
    setNativeInputValue?.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function pressEnter() {
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
  });
}

const pass = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  actions.choices.mockImplementation(({ search = "" }: RecordChoicesInput) => {
    const records = [AUMANN, BRANDT].filter(({ title }) => JSON.stringify(title).includes(search));
    return Promise.resolve({
      ok: true,
      data: { typeLabel: "Organization", records, page: 1, pageSize: 25, total: records.length, schemaRevision: 1 },
    });
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <RecordLinkPicker
        failed={false}
        label="Organizations"
        linkLabels={{}}
        linked={[]}
        typeId={TYPE}
        onOpenRecord={vi.fn()}
        onRetry={vi.fn()}
        onToggle={onToggle}
      />,
    ),
  );
  await pass(0);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("searching for a record to link", () => {
  it("links nothing from the list of the text before while the typed name is still to be looked up", async () => {
    expect(offered()).toEqual(["Aumann GmbH", "Brandt AG"]);

    type("Brandt");
    pressEnter();

    expect(onToggle).not.toHaveBeenCalled();
    expect(offered()).toEqual([]);
    expect(document.querySelector('[role="status"]')).not.toBeNull();

    await pass(SEARCH_DEBOUNCE_MS);
    expect(offered()).toEqual(["Brandt AG"]);
    pressEnter();

    expect(onToggle).toHaveBeenCalledExactlyOnceWith(BRANDT, false);
  });
});
