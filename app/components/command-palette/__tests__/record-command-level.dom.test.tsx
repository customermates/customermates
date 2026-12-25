import type { Root } from "react-dom/client";
import type { PaletteLevel } from "../global-search-modal.store";
import type { RecordEditorStore } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-editor.store";
import type { RecordChoicesInput } from "@/features/records/get-record-choices.interactor";
import type { RecordMember } from "@/features/records/record-model.schema";

import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ choices: vi.fn(), users: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/actions", () => ({
  getActiveUsersAction: actions.users,
}));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({ recordActions: { getRecordChoicesAction: actions.choices } }),
}));

import { Command, CommandInput, CommandList } from "@/components/ui/command";
import { SEARCH_DEBOUNCE_MS } from "@/core/utils/debounce";
import { RecordCommandLevel } from "../record-command-level";

const CONTACT = "10000000-0000-4000-8000-000000000001";
const ORGANIZATION = "10000000-0000-4000-8000-000000000002";
const WORKS_AT = "10000000-0000-4000-8000-000000000003";
const ORGANIZATIONS = [
  { recordId: "20000000-0000-4000-8000-000000000001", name: "Aumann GmbH" },
  { recordId: "20000000-0000-4000-8000-000000000002", name: "Brandt AG" },
];
const MEMBERS: RecordMember[] = [
  { id: "30000000-0000-4000-8000-000000000001", firstName: "Anna", lastName: "Berg", avatarUrl: null },
  { id: "30000000-0000-4000-8000-000000000002", firstName: "Mara", lastName: "Lind", avatarUrl: null },
];

const editor = {
  fields: [],
  form: { assignedUserIds: [], values: {} },
  record: null,
  presentation: {
    linkLabels: {},
    model: {
      relationships: [
        {
          id: WORKS_AT,
          sourceTypeId: CONTACT,
          targetTypeId: ORGANIZATION,
          sourceCardinality: "many",
          targetCardinality: "many",
        },
      ],
    },
  },
  stageLink: vi.fn(),
  onChange: vi.fn(),
  onSubmit: vi.fn(() => Promise.resolve()),
};
let root: Root;

function Palette({ level }: { level: PaletteLevel }) {
  const [query, setQuery] = useState("");
  return (
    <Command shouldFilter={false}>
      <CommandInput value={query} onValueChange={setQuery} />

      <CommandList>
        <RecordCommandLevel
          editor={editor as unknown as RecordEditorStore}
          level={level}
          query={query}
          onApplied={vi.fn()}
        />
      </CommandList>
    </Command>
  );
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

async function open(level: PaletteLevel) {
  act(() => root.render(<Palette level={level} />));
  await pass(0);
}

beforeEach(() => {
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
    const records = ORGANIZATIONS.filter(({ name }) => name.includes(search)).map(({ recordId, name }) => ({
      ref: { typeId: ORGANIZATION, recordId },
      title: { state: "value", value: { kind: "text", value: name } },
    }));
    return Promise.resolve({
      ok: true,
      data: { typeLabel: "Organization", records, page: 1, pageSize: 25, total: records.length, schemaRevision: 1 },
    });
  });
  actions.users.mockImplementation(({ searchTerm = "" }: { searchTerm?: string }) =>
    Promise.resolve({ ok: true, data: { items: MEMBERS.filter(({ firstName }) => firstName.includes(searchTerm)) } }),
  );
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a name typed quickly and confirmed with enter", () => {
  it("links the record that was typed, never one from the list of the text before", async () => {
    await open({ kind: "link", relationId: WORKS_AT, direction: "outgoing", label: "Organizations" });
    expect(offered()).toEqual(["Aumann GmbH", "Brandt AG"]);

    type("Brandt");
    pressEnter();
    expect(editor.stageLink).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("GlobalSearch.loading");
    expect(document.body.textContent).not.toContain("GlobalSearch.noResults");

    await pass(SEARCH_DEBOUNCE_MS);
    expect(offered()).toEqual(["Brandt AG"]);
    pressEnter();
    expect(editor.stageLink).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: "link",
        record: { typeId: ORGANIZATION, recordId: ORGANIZATIONS[1].recordId },
      }),
      expect.anything(),
      undefined,
    );
    expect(editor.onSubmit).toHaveBeenCalledTimes(1);
  });

  it("assigns the person who was typed, never one from the list of the text before", async () => {
    await open({ kind: "assign", label: "Assigned to" });
    expect(offered()).toEqual([expect.stringContaining("Anna Berg"), expect.stringContaining("Mara Lind")]);

    type("Mara");
    pressEnter();
    expect(editor.onChange).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("GlobalSearch.loading");

    await pass(SEARCH_DEBOUNCE_MS);
    expect(offered()).toEqual([expect.stringContaining("Mara Lind")]);
    pressEnter();
    expect(editor.onChange).toHaveBeenCalledExactlyOnceWith("assignedUserIds", [MEMBERS[1].id]);
    expect(editor.onSubmit).toHaveBeenCalledTimes(1);
  });
});
