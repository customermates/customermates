import type { ComponentProps, ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { AppModalActionProps } from "@/components/modal/app-modal-action";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { CalendarPlus, Settings2, Sparkles, Trash2, Workflow } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const screen = vi.hoisted(() => ({ wide: false }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-media-query", () => ({ useIsWiderThan: () => screen.wide }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, ...props }: ComponentProps<"a"> & { children: ReactNode }) => <a {...props}>{children}</a>,
}));

import { TopBarActionButtons, TopBarMoreButton } from "../top-bar-action-buttons";
import { findAnchorElement } from "../top-bar-anchor";
import { TopBarMenuRows } from "../top-bar-menu";

let container: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => root.render(node));
}

function names() {
  return Array.from(container.querySelectorAll("a, button")).map((control) => control.getAttribute("aria-label"));
}

function control(name: string) {
  const found = container.querySelector<HTMLElement>(`[aria-label="${name}"]`);
  if (!found) throw new Error(`Missing control: ${name}`);
  return found;
}

function open(name: string) {
  act(() => {
    control(name).dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true, cancelable: true }));
  });
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]'));

function row(name: string) {
  const found = rows().find((candidate) => candidate.textContent === name);
  if (!found) throw new Error(`Missing row: ${name}`);
  return found;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const ask = vi.fn();
const schedule = vi.fn();
const remove = vi.fn();

const ACTIONS: AppModalActionProps[] = [
  { id: "ask-ai", kind: "assistant", icon: Sparkles, label: "Ask Mate", onClick: ask },
  { id: "schedule", anchorId: "record-schedule", icon: CalendarPlus, label: "Schedule meeting", onClick: schedule },
  { id: "customize", kind: "customize", icon: Settings2, label: "Customize", disabled: true, onClick: vi.fn() },
  { id: "delete", icon: Trash2, label: "Delete", variant: "destructive", onClick: remove },
];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  screen.wide = false;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("TopBarActionButtons", () => {
  it("shows every action as a button of its own where there is room", () => {
    screen.wide = true;
    render(<TopBarActionButtons actions={ACTIONS} />);

    expect(names()).toEqual(["Ask Mate", "Customize", "Schedule meeting", "Delete"]);
  });

  it("keeps the first action and one menu with the others on a phone, in the same order", () => {
    render(<TopBarActionButtons actions={ACTIONS} />);

    expect(names()).toEqual(["Ask Mate", "Common.actions.moreActions"]);
    open("Common.actions.moreActions");
    expect(rows().map((entry) => entry.textContent)).toEqual(["Customize", "Schedule meeting", "Delete"]);
    expect(document.querySelector('[role="menu"]')?.getAttribute("aria-labelledby")).toBe(
      control("Common.actions.moreActions").id,
    );
  });

  it("keeps the main action of the page where it stands", () => {
    render(<TopBarActionButtons actions={ACTIONS} main="delete" />);

    expect(names()).toEqual(["Common.actions.moreActions", "Delete"]);
    open("Common.actions.moreActions");
    expect(rows().map((entry) => entry.textContent)).toEqual(["Ask Mate", "Customize", "Schedule meeting"]);
  });

  it("says the main action of the page in words, the others by their symbol alone", () => {
    screen.wide = true;
    render(<TopBarActionButtons actions={ACTIONS} main="schedule" />);

    expect(names()).toEqual(["Ask Mate", "Customize", "Schedule meeting", "Delete"]);
    expect(container.textContent).toBe("Schedule meeting");
    expect(control("Schedule meeting").id).toBe("record-schedule");
    act(() => control("Schedule meeting").click());
    expect(schedule).toHaveBeenCalledOnce();
  });

  it("leaves two actions as they are, a menu would save no room", () => {
    render(<TopBarActionButtons actions={ACTIONS.slice(0, 2)} />);

    expect(names()).toEqual(["Ask Mate", "Schedule meeting"]);
  });

  it("carries locks, colour and anchors over to the rows", () => {
    render(<TopBarActionButtons actions={ACTIONS} />);
    open("Common.actions.moreActions");

    expect(row("Customize").getAttribute("aria-disabled")).toBe("true");
    expect(row("Delete").dataset.variant).toBe("destructive");
    expect(row("Schedule meeting").id).toBe("record-schedule");
  });

  it("runs an action once the menu has closed, and what it opens finds the focus on the menu button", async () => {
    const focused: (Element | null)[] = [];
    render(<TopBarActionButtons actions={ACTIONS} />);
    open("Common.actions.moreActions");
    act(() => row("Delete").click());

    expect(remove).not.toHaveBeenCalled();
    remove.mockImplementation(() => queueMicrotask(() => focused.push(document.activeElement)));
    await settle();

    expect(remove).toHaveBeenCalledOnce();
    expect(rows()).toEqual([]);
    expect(focused).toEqual([control("Common.actions.moreActions")]);
  });

  it("leads to the menu button for a control that waits inside, and to the row once the menu is open", () => {
    render(<TopBarActionButtons actions={ACTIONS} />);

    expect(findAnchorElement("record-schedule")).toBe(control("Common.actions.moreActions"));
    expect(findAnchorElement("record")).toBeNull();
    open("Common.actions.moreActions");
    expect(findAnchorElement("record-schedule")).toBe(row("Schedule meeting"));
  });

  it("shows on the menu button that an action inside is running, and still opens", () => {
    const resync: AppModalActionProps = { id: "resync", icon: Workflow, label: "Resync", busy: true, onClick: vi.fn() };
    render(<TopBarActionButtons actions={[...ACTIONS, resync]} />);

    expect(control("Common.actions.moreActions").querySelector(".lucide-loader-circle")).not.toBeNull();
    open("Common.actions.moreActions");
    expect(row("Resync").getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the state of an action that turns something on and off", () => {
    const panel = (pressed: boolean): AppModalActionProps[] => [
      ...ACTIONS,
      { id: "panel", icon: Workflow, label: "Panel", pressed, onClick: vi.fn() },
    ];
    render(<TopBarActionButtons actions={panel(false)} />);
    expect(control("Common.actions.moreActions").querySelector("[data-top-bar-mark]")).toBeNull();

    render(<TopBarActionButtons actions={panel(true)} />);
    expect(control("Common.actions.moreActions").querySelector("[data-top-bar-mark]")).not.toBeNull();
    open("Common.actions.moreActions");
    expect(row("Panel").getAttribute("role")).toBe("menuitemcheckbox");
    expect(row("Panel").getAttribute("aria-checked")).toBe("true");
    expect(row("Panel").querySelector("[data-top-bar-mark]")).not.toBeNull();
    expect(row("Delete").hasAttribute("aria-checked")).toBe(false);
  });
});

describe("TopBarMenuRows", () => {
  function renderRows(actions: ComponentProps<typeof TopBarMenuRows>["actions"]) {
    render(
      <TopBarMoreButton rows={actions}>
        <TopBarMenuRows actions={actions} />
      </TopBarMoreButton>,
    );
    open("Common.actions.moreActions");
  }

  it("keeps a link a link, inside the app and outside", () => {
    renderRows([
      { id: "automate", anchorId: "list-automate", icon: Workflow, label: "Automate", href: "/automations?new=1" },
      { id: "help", icon: Workflow, label: "Help", href: "https://example.com", external: true },
    ]);

    expect(row("Automate").tagName).toBe("A");
    expect(row("Automate").id).toBe("list-automate");
    expect(row("Automate").getAttribute("href")).toBe("/automations?new=1");
    expect(row("Help").getAttribute("target")).toBe("_blank");
    expect(row("Help").getAttribute("rel")).toBe("noreferrer");
  });

  it("shows how much waits behind a row and that something is set there", () => {
    renderRows([
      { id: "channels", icon: Workflow, label: "Channels", count: 2, onClick: vi.fn() },
      { id: "appearance", icon: Workflow, label: "Appearance", marked: true, onClick: vi.fn() },
      { id: "refresh", icon: Workflow, label: "Refresh", busy: true, onClick: vi.fn() },
    ]);

    expect(rows()[0]?.textContent).toBe("Channels2");
    expect(rows()[1]?.querySelector("[data-top-bar-mark]")).not.toBeNull();
    expect(rows()[2]?.querySelector("[data-top-bar-mark]")).toBeNull();
    expect(rows()[2]?.getAttribute("aria-disabled")).toBe("true");
    expect(control("Common.actions.moreActions").querySelector("[data-top-bar-mark]")).not.toBeNull();
  });
});
