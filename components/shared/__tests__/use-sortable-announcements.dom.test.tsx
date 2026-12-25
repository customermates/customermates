import type { Active, DndContextProps, Over } from "@dnd-kit/core";
import type { Root } from "react-dom/client";

import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import german from "@/i18n/locales/de.json";

vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTranslations: () => createTranslator({ locale: "de", messages: german }),
}));

import { DragHandle } from "../drag-handle";
import { useSortableAnnouncements } from "../use-sortable-announcements";

const COLUMNS = ["name", "stage", "value"];
const LABELS: Record<string, string> = { name: "Name", stage: "Phase", value: "Wert" };
const LISTS_THAT_SORT = [
  "app/[locale]/(protected)/onboarding/wizard/components/setup/setup-question-field.tsx",
  "app/[locale]/(protected)/w/[workspace]/configure/components/configure-list-pane.tsx",
  "app/[locale]/(protected)/w/[workspace]/configure/components/field-options-editor.tsx",
  "app/components/navigation/nav-sections.tsx",
  "app/components/navigation/sidebar-customize.tsx",
  "components/data-view/header/column-visibility-list.tsx",
];

let container: HTMLDivElement;
let root: Root;
let accessibility: DndContextProps["accessibility"];

function Probe({ group }: { group?: string }) {
  accessibility = useSortableAnnouncements(
    (id) => LABELS[id],
    group ? () => ({ group, place: 1, total: 2 }) : undefined,
  );
  return null;
}

const entry = (id: string, items = COLUMNS) =>
  ({
    id,
    data: { current: { sortable: { containerId: "list", index: items.indexOf(id), items } } },
  }) as unknown as Active & Over;

function spoken() {
  const announcements = accessibility?.announcements;
  if (!announcements) throw new Error("Expected announcements");
  return announcements;
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("moving an entry of a list with the keyboard", () => {
  it("is explained and announced in the language of the app, with names and places", () => {
    const active = entry("name");

    expect(accessibility?.screenReaderInstructions?.draggable).toContain("Drücke die Leertaste");
    expect(spoken().onDragStart({ active })).toBe("Name aufgenommen.");
    expect(spoken().onDragOver({ active, over: entry("name") })).toBeUndefined();
    expect(spoken().onDragOver({ active, over: entry("value") })).toBe("Name steht jetzt auf Platz 3 von 3.");
    expect(spoken().onDragOver({ active, over: entry("name") })).toBe("Name steht jetzt auf Platz 1 von 3.");
    expect(spoken().onDragEnd({ active, over: entry("stage") })).toBe("Name abgelegt.");
    expect(spoken().onDragCancel({ active, over: null })).toBe("Verschieben von Name abgebrochen.");
  });

  it("counts the entry along in a list it comes to from another one", () => {
    const active = entry("name");
    spoken().onDragStart({ active });

    expect(spoken().onDragOver({ active, over: entry("value", ["stage", "value"]) })).toBe(
      "Name steht jetzt auf Platz 2 von 3.",
    );
  });

  it("names the group when the list has groups", () => {
    act(() => root.render(<Probe group="Vertrieb" />));
    const active = entry("name");
    spoken().onDragStart({ active });

    expect(spoken().onDragOver({ active, over: entry("stage") })).toBe("Name: Vertrieb, Platz 1 von 2.");
  });

  it.each(LISTS_THAT_SORT)("is announced this way in %s", (file) => {
    const source = readFileSync(file, "utf8");

    expect(source).toContain("useSortableAnnouncements(");
    expect(source).toMatch(/<DndContext\s+accessibility=\{accessibility\}/u);
  });

  it("starts at a handle that carries no English kind", () => {
    const attributes = { "aria-roledescription": "sortable", role: "button", tabIndex: 0 };
    act(() =>
      root.render(<DragHandle attributes={attributes as never} label="Zum Neuanordnen ziehen: Name" listeners={{}} />),
    );

    expect(container.querySelector("button")?.hasAttribute("aria-roledescription")).toBe(false);
  });
});
