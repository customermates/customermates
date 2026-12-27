import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const route = vi.hoisted(() => ({ params: new URLSearchParams() }));

vi.mock("next/navigation", () => ({ useSearchParams: () => route.params }));

import { TemplateGallery } from "../template-gallery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LABELS = {
  all: "All",
  filterLabel: "Filter by area",
  noResults: "No template matches.",
  open: "Open template",
  searchLabel: "Search templates",
  searchPlaceholder: "Search by job or profession",
  worksWith: "Works with Claude",
};
const FAMILIES = [
  { id: "sales", label: "Sales" },
  { id: "trades", label: "Trades" },
];
const ITEMS = [
  { family: "sales", name: "Sales pipeline", slug: "sales-pipeline" },
  { family: "sales", name: "Trade fair leads", slug: "trade-fair-leads" },
  { family: "trades", name: "Roofing jobs", slug: "roofing-jobs" },
].map((item) => ({ ...item, familyLabel: item.family, href: `/templates/${item.slug}`, summary: "" }));

let container: HTMLDivElement;
let root: Root;

function showGallery() {
  act(() => root.render(<TemplateGallery families={FAMILIES} items={ITEMS} labels={LABELS} />));
}

function openGallery() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  showGallery();
}

function leaveGallery() {
  act(() => root.unmount());
  container.remove();
}

const chosenArea = () => container.querySelector('button[aria-pressed="true"]')?.textContent;
const field = () => container.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
const shown = () =>
  [...container.querySelectorAll<HTMLElement>("[data-template-card]")].map((card) => card.dataset.templateCard);

function choose(label: string) {
  act(() => [...container.querySelectorAll("button")].find((button) => button.textContent === label)?.click());
}

function search(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => window.history.replaceState(null, "", "/en/templates?utm_source=example"));
afterEach(leaveGallery);

describe("the list of templates", () => {
  it("shows the chosen area and the search again to a person who comes back", () => {
    openGallery();
    expect([chosenArea(), field().value, shown()]).toEqual([
      "All",
      "",
      ["sales-pipeline", "trade-fair-leads", "roofing-jobs"],
    ]);

    choose("Sales");
    search("fair");
    expect(shown()).toEqual(["trade-fair-leads"]);

    leaveGallery();
    openGallery();
    expect([chosenArea(), field().value, shown()]).toEqual(["Sales", "fair", ["trade-fair-leads"]]);
  });

  it("leaves nothing in the address once the choice is taken back", () => {
    openGallery();
    choose("Trades");
    search("roof");
    expect(window.location.search).toBe("?utm_source=example&area=trades&search=roof");

    choose("All");
    search("");
    expect(window.location.search).toBe("?utm_source=example");
  });

  it("shows every template again when a link in the menu opens the page without a choice", () => {
    openGallery();
    choose("Sales");
    search("fair");

    window.history.pushState(null, "", "/en/templates");
    route.params = new URLSearchParams(window.location.search);
    showGallery();

    expect([chosenArea(), field().value]).toEqual(["All", ""]);
    expect(shown()).toHaveLength(ITEMS.length);
  });

  it("shows every template for an area that does not exist", () => {
    window.history.replaceState(null, "", "/en/templates?area=unknown");
    openGallery();

    expect(chosenArea()).toBe("All");
    expect(shown()).toHaveLength(ITEMS.length);
  });
});
