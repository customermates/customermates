import type { MouseEventHandler, ReactNode } from "react";
import type { Root } from "react-dom/client";

import { CircleIcon } from "lucide-react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type LinkProps = { children: ReactNode; onClick?: MouseEventHandler };

const { sidebarLayoutStore, Link } = vi.hoisted(() => ({
  sidebarLayoutStore: {
    layout: null,
    editingSection: null,
    setEditingSection: vi.fn(),
    save: vi.fn(() => Promise.resolve(true)),
  },
  Link: ({ children, onClick }: LinkProps) => (
    <a href="#page" onClick={onClick}>
      {children}
    </a>
  ),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/navigation", () => ({ IntlLink: Link }));
vi.mock("@/components/shared/app-link", () => ({ AppLink: Link }));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ sidebarLayoutStore }) }));

import { SidebarProvider } from "@/components/ui/sidebar";

import { NavSections } from "../nav-sections";

const CLICKS_STOPPED_BY_DND_KIT_MS = 50;

const onNavigate = vi.fn();
const items = ["contacts", "tasks"].map((key) => ({
  key,
  title: key,
  href: `/${key}`,
  icon: CircleIcon,
  visible: true,
}));

let container: HTMLDivElement;
let root: Root;

const inContacts = (selector: string) => container.querySelector(`[data-sidebar-item="contacts"] ${selector}`);
const mouse = (target: EventTarget | null | undefined, type: string, at = 0) =>
  act(async () => {
    target?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at, clientY: at }));
    await Promise.resolve();
  });

async function dragContacts() {
  await mouse(inContacts("a"), "mousedown");
  await mouse(document, "mousemove", 20);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <SidebarProvider>
        <NavSections
          customizable
          groups={[{ key: "data", label: "Data", items }]}
          selectedKey={null}
          onNavigate={onNavigate}
        />
      </SidebarProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("an entry of the sidebar whose drag was cancelled", () => {
  it("is not opened when the mouse button is released long after Escape, and opens with the next click", async () => {
    await dragContacts();
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true })));
    vi.advanceTimersByTime(1000);

    await mouse(inContacts("a"), "pointerup");
    await mouse(inContacts("a"), "click");
    expect(onNavigate).not.toHaveBeenCalled();

    await mouse(inContacts("a"), "pointerdown");
    await mouse(inContacts("a"), "click");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("contacts");
  });
});

describe("an entry of the sidebar that was just dropped", () => {
  beforeEach(async () => {
    await dragContacts();
    await mouse(document, "mouseup", 20);
    vi.advanceTimersByTime(CLICKS_STOPPED_BY_DND_KIT_MS);
  });

  it("is not opened by the click that ends the drag", async () => {
    await mouse(inContacts("a"), "click");
    expect(onNavigate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(400);
    await mouse(inContacts("a"), "click");
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("contacts");
  });

  it("answers a click in its menu at once", async () => {
    await mouse(inContacts('[data-slot="dropdown-menu-trigger"]'), "pointerdown");
    const entries = [...document.querySelectorAll('[role="menuitem"]')];
    await mouse(
      entries.find(({ textContent }) => textContent === "SidebarCustomize.hide"),
      "click",
    );

    expect(sidebarLayoutStore.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hidden: ["contacts"] }));
  });
});
