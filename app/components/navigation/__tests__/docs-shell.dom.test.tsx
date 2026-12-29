import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pathname: "" }));

vi.mock("@/i18n/navigation", () => ({ usePathname: () => state.pathname }));
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/app/[locale]/(static)/docs/components/docs-sidebar", () => ({ DocsSidebar: () => null }));
vi.mock("@/app/[locale]/(static)/docs/components/docs-topbar", () => ({ DocsTopBar: () => null }));

import { DocsShell } from "../docs-shell";

import { PageContainer } from "@/components/shared/page-container";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const historyEntry = { key: "" };

let container: HTMLDivElement;
let root: Root;

function open(entry: string, pathname: string) {
  historyEntry.key = entry;
  state.pathname = pathname;
  act(() =>
    root.render(
      <DocsShell appMode="cloud">
        <PageContainer key={pathname}>
          <pre />
        </PageContainer>
      </DocsShell>,
    ),
  );
}

function scroll(selector: string, top: number) {
  const box = container.querySelector(selector);
  if (!box) throw new Error(`The page has no ${selector}`);
  box.scrollTop = top;
  act(() => {
    box.dispatchEvent(new Event("scroll"));
  });
}

const position = () => container.querySelector("#scroll-container")?.scrollTop;

beforeEach(() => {
  vi.stubGlobal("navigation", { currentEntry: historyEntry });
  Element.prototype.scrollTo = function (this: Element, { top = this.scrollTop }: ScrollToOptions) {
    this.scrollTop = top;
  } as typeof Element.prototype.scrollTo;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("DocsShell", () => {
  it("opens a page the reader comes back to where they left it, also after a page outside the docs", () => {
    open("webhooks", "/docs/webhooks");
    scroll("#scroll-container", 5000);
    open("mcp", "/docs/mcp");
    expect(position(), "a page opened by a link").toBe(0);
    scroll("#scroll-container", 300);

    open("webhooks", "/docs/webhooks");
    expect(position()).toBe(5000);

    act(() => root.unmount());
    root = createRoot(container);
    open("mcp", "/docs/mcp");
    expect(position()).toBe(300);
  });

  it("does not take a table or a code box that is pushed sideways for the page", () => {
    open("n8n", "/docs/n8n");
    scroll("#scroll-container", 700);
    scroll("pre", 40);
    open("licence", "/docs/licence");

    open("n8n", "/docs/n8n");
    expect(position()).toBe(700);
  });

  it("opens the closed group in which the section stands that the address names", () => {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this.id);
    };
    window.history.replaceState(null, "", "/en/docs/openapi#listRoles");
    state.pathname = "/docs/openapi";
    act(() =>
      root.render(
        <DocsShell appMode="cloud">
          <PageContainer>
            <details id="roles">
              <p id="listRoles" />
            </details>

            <details id="rules" />
          </PageContainer>
        </DocsShell>,
      ),
    );

    expect([...container.querySelectorAll("details")].map(({ id, open }) => [id, open])).toEqual([
      ["roles", true],
      ["rules", false],
    ]);
    expect(shown).toEqual(["listRoles"]);
    window.history.replaceState(null, "", "/");
  });
});
