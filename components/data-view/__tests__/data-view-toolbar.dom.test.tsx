import type { ComponentProps, ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { BaseDataViewStore } from "@/core/base/base-data-view.store";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { RefreshCw, Settings2 } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type DisplayOptionsProps = { id?: string; folded: boolean; open: boolean; onOpenChange: (open: boolean) => void };

const harness = vi.hoisted(() => ({
  wide: false,
  mate: true,
  inUse: false,
  ask: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => harness.wide }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: ComponentProps<"a"> & { children: ReactNode }) => <a {...props}>{children}</a>,
}));
vi.mock("../views/use-view-ai", () => ({
  useViewAi: () => ({ available: harness.mate, openCurrent: harness.ask }),
}));
vi.mock("../header/filter-popover", () => ({
  FilterPopover: ({ id }: { id?: string }) => <button aria-label="Filter" id={id} type="button" />,
}));
vi.mock("../header/data-view-display-options", () => ({
  displayOptionsInUse: () => harness.inUse,
  DataViewDisplayOptions: ({ id, folded, open, onOpenChange }: DisplayOptionsProps) => (
    <>
      {!folded && <button aria-label="Appearance" id={id} type="button" onClick={() => onOpenChange(true)} />}

      {open && <button aria-label="Close appearance" type="button" onClick={() => onOpenChange(false)} />}
    </>
  ),
}));

import { findAnchorElement } from "@/components/shared/top-bar-anchor";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DataViewToolbar } from "../data-view-toolbar";

type Item = { id: string };
type Props = ComponentProps<typeof DataViewToolbar<Item>>;

const add = vi.fn();
const refresh = vi.fn();
const exportList = vi.fn();
const importList = vi.fn();

const store = { isReady: true, canExport: true, canCreate: true } as unknown as BaseDataViewStore<Item>;

const RECORD_LIST: Props = {
  store,
  anchorScope: "records",
  automateHref: "/automations?new=1",
  menuActions: [{ id: "configure", icon: Settings2, label: "Configure", href: "/configure" }],
  shareMenu: <DropdownMenuItem>Share this view</DropdownMenuItem>,
  addLabel: "New contact",
  onAdd: add,
  onExport: exportList,
  onExportWorkbook: exportList,
  onImport: importList,
};

let container: HTMLDivElement;
let root: Root;

function render(props: Props) {
  act(() => root.render(<DataViewToolbar {...props} />));
}

function names() {
  return Array.from(container.querySelectorAll("a, button")).map((control) => control.getAttribute("aria-label"));
}

function control(name: string) {
  const found = container.querySelector<HTMLElement>(`[aria-label="${name}"]`);
  if (!found) throw new Error(`Missing control: ${name}`);
  return found;
}

function openMenu(name: string) {
  act(() => {
    control(name).dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true, cancelable: true }));
  });
}

function groups() {
  const groups: string[][] = [[]];
  for (const entry of document.querySelectorAll('[role="menu"] :is([role="menuitem"], [role="separator"])')) {
    if (entry.getAttribute("role") === "separator") groups.push([]);
    else groups.at(-1)?.push(entry.textContent ?? "");
  }
  return groups;
}

async function choose(name: string) {
  const row = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
    (entry) => entry.textContent === name,
  );
  if (!row) throw new Error(`Missing row: ${name}`);
  act(() => row.click());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const MORE = "Common.actions.moreActions";
const ADD = "New contact";
const ASK = "DataView.views.askAi";
const APPEARANCE = "Common.ariaLabels.tooltipFields";

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  harness.wide = false;
  harness.mate = true;
  harness.inUse = false;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("DataViewToolbar where there is room", () => {
  it("shows every action, and the transfers and links in their menu", () => {
    harness.wide = true;
    render(RECORD_LIST);

    expect(names()).toEqual([
      ASK,
      "AutomationRules.automate",
      "Filter",
      "Appearance",
      MORE,
      "DataView.share.menu",
      ADD,
    ]);
    openMenu(MORE);
    expect(groups()).toEqual([
      ["DataTransfer.export.xlsxAction", "DataTransfer.export.action", "DataTransfer.import.action", "Configure"],
    ]);
  });

  it("offers no menu that would be empty", () => {
    harness.wide = true;
    render({ ...RECORD_LIST, menuActions: [], onExport: undefined, onImport: undefined });

    expect(names()).not.toContain(MORE);
  });
});

describe("DataViewToolbar on a phone", () => {
  it("leaves the filter, one menu and the main action, so that the page keeps its title", () => {
    render(RECORD_LIST);

    expect(names()).toEqual(["Filter", MORE, ADD]);
    expect(control(MORE).id).toBe("records-more");
    openMenu(MORE);
    expect(groups()).toEqual([
      [ASK, "AutomationRules.automate", APPEARANCE],
      ["DataTransfer.export.xlsxAction", "DataTransfer.export.action", "DataTransfer.import.action", "Configure"],
      ["Share this view"],
    ]);
    expect(document.getElementById("records-display-options")?.textContent).toBe(APPEARANCE);
    expect(document.getElementById("records-ask-ai")?.textContent).toBe(ASK);
  });

  it("opens the appearance from the menu, with the focus back on the menu button", async () => {
    render(RECORD_LIST);
    openMenu(MORE);
    await choose(APPEARANCE);

    expect(control("Close appearance")).not.toBeNull();
    expect(document.activeElement).toBe(control(MORE));
    act(() => control("Close appearance").click());
    expect(names()).toEqual(["Filter", MORE, ADD]);
  });

  it("leaves the appearance open when the phone is turned", async () => {
    render(RECORD_LIST);
    openMenu(MORE);
    await choose(APPEARANCE);

    harness.wide = true;
    render({ ...RECORD_LIST, store: { ...store } as typeof store });
    expect(names()).toContain("Appearance");
    expect(names()).toContain("Close appearance");

    harness.wide = false;
    render({ ...RECORD_LIST, store: { ...store } as typeof store });
    expect(names()).toEqual(["Filter", "Close appearance", MORE, ADD]);
  });

  it("leads to the menu button for every control that waits inside", () => {
    render(RECORD_LIST);

    expect(findAnchorElement("records-display-options")).toBe(control(MORE));
    expect(findAnchorElement("records-ask-ai")).toBe(control(MORE));
    expect(findAnchorElement("records-filter")).toBe(control("Filter"));
  });

  it("carries the mark of a changed appearance over to the menu button", () => {
    render(RECORD_LIST);
    expect(container.querySelector("[data-top-bar-mark]")).toBeNull();

    harness.inUse = true;
    render({ ...RECORD_LIST, store: { ...store } as typeof store });
    expect(control(MORE).querySelector("[data-top-bar-mark]")).not.toBeNull();
  });

  it("puts the actions of the page behind the appearance", () => {
    const actions = [{ id: "refresh", icon: RefreshCw, label: "Refresh", onClick: refresh }];
    render({ store, actions, showDisplayOptions: false });

    expect(names()).toEqual(["Filter", MORE]);
    openMenu(MORE);
    expect(groups()).toEqual([[ASK, "Refresh"]]);
  });

  it("keeps a single action as it is, a menu would save no room", () => {
    harness.mate = false;
    render({ store, addLabel: ADD, onAdd: add });
    expect(names()).toEqual(["Filter", "Appearance", ADD]);

    render({ store, menuActions: RECORD_LIST.menuActions, showDisplayOptions: false });
    expect(names()).toEqual(["Filter", MORE]);
    openMenu(MORE);
    expect(groups()).toEqual([["Configure"]]);
  });

  it("uses the menu for a single action with a number, a button alone would not show it", () => {
    harness.mate = false;
    const actions = [{ id: "accounts", icon: RefreshCw, label: "Accounts", count: 2, onClick: refresh }];
    render({ store, actions, showDisplayOptions: false });

    expect(names()).toEqual(["Filter", MORE]);
    expect(control(MORE).querySelector("[data-top-bar-mark]")).not.toBeNull();
    openMenu(MORE);
    expect(groups()).toEqual([["Accounts2"]]);
  });
});
