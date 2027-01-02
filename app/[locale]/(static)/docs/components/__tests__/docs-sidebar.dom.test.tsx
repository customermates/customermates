import type { ComponentProps } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "en", mobile: true, push: vi.fn(), report: vi.fn() }));

vi.mock("@/core/errors/report-application-error", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportApplicationError: state.report,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/en/docs/quickstart" }));
vi.mock("next-intl", () => ({ useLocale: () => state.locale, useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/components/shared/themed-image", () => ({ ThemedImage: () => null }));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ children, href, onClick, ...props }: ComponentProps<"a">) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
    >
      {children}
    </a>
  ),
  usePathname: () => "/docs/quickstart",
  useRouter: () => ({ push: state.push }),
}));

import { DocsSidebar } from "../docs-sidebar";

import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let root: Root;

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <SidebarProvider>
        <DocsSidebar />

        <SidebarTrigger />
      </SidebarProvider>,
    ),
  );
}

const INDEX = [
  {
    headings: [{ anchor: "retries", title: "What if a delivery fails?" }],
    kind: "guide",
    name: "Webhooks",
    path: "/docs/webhooks",
    title: "Webhooks: Signatures",
  },
  { kind: "endpoint", name: "List webhooks", path: "/docs/openapi/listWebhooks" },
];

const click = (element: HTMLElement | null | undefined) => act(() => element?.click());
const openList = () => click(document.querySelector<HTMLElement>('[data-slot="sidebar-trigger"]'));
const linksInDrawer = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-mobile="true"] a')];
const field = () => document.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
const hits = () => [...document.querySelectorAll("[data-docs-search-hits] a")].map((link) => link.getAttribute("href"));
const status = () => document.querySelector('[role="status"]')?.textContent;

function search(text: string) {
  return act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

function pressEnter() {
  return act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await Promise.resolve();
  });
}

const answer = vi.fn();

function answerLater() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  answer.mockImplementationOnce(() => promise);
  return (response: Response) =>
    act(async () => {
      resolve(response);
      await new Promise((done) => setTimeout(done));
    });
}

beforeEach(() => {
  state.locale = "en";
  state.mobile = true;
  state.push.mockClear();
  state.report.mockClear();
  answer.mockReset().mockImplementation(() => Promise.resolve(Response.json(INDEX)));
  vi.stubGlobal("fetch", answer);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("DocsSidebar", () => {
  it("closes on a phone with whatever the reader chooses, so that it does not cover the page", () => {
    mount();
    openList();
    const targets = linksInDrawer().map((link) => link.getAttribute("href"));
    expect(targets).toEqual(expect.arrayContaining(["/", "/docs", "/docs/quickstart", "/docs/mcp"]));

    for (const [index, target] of targets.entries()) {
      if (linksInDrawer().length === 0) openList();
      click(linksInDrawer()[index]);
      expect(linksInDrawer(), `${target}`).toHaveLength(0);
    }
  });

  it("stays beside the page on a computer", () => {
    state.mobile = false;
    mount();

    click(document.querySelector<HTMLElement>('aside a[href="/docs/mcp"]'));
    expect(document.querySelector("aside")?.getAttribute("data-state")).toBe("expanded");
  });
});

describe("the search field above the list of pages", () => {
  it("says once that the index does not come, keeps the list, and asks again with the next letter", async () => {
    state.mobile = false;
    const arrive = answerLater();
    mount();

    await search("w");
    await search("we");
    await arrive(new Response(null, { status: 503 }));
    expect(status()).toBe("DocsSidebar.searchFailed");
    expect(state.report).toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(document.querySelector('aside a[href="/docs/mcp"]')).not.toBeNull();

    await search("web");
    await vi.waitFor(() => expect(hits()).toHaveLength(2));
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it("says nothing about a failed index under a field that is empty again", async () => {
    state.mobile = false;
    state.locale = "fr";
    const arrive = answerLater();
    mount();

    await search("w");
    await search("");
    await arrive(new Response(null, { status: 503 }));
    expect(state.report).toHaveBeenCalledTimes(1);
    expect(status()).toBe("");
  });

  it("opens the first page when the index arrives after Enter, unless the reader has gone on", async () => {
    state.mobile = false;
    state.locale = "it";
    const arrive = answerLater();
    mount();
    act(() => field().focus());
    await search("webhooks");
    await pressEnter();
    expect(state.push).not.toHaveBeenCalled();
    await arrive(Response.json(INDEX));
    expect(state.push.mock.calls).toEqual([["/docs/webhooks"]]);

    act(() => root.unmount());
    state.push.mockClear();
    state.locale = "nl";
    const arriveLate = answerLater();
    mount();
    act(() => field().focus());
    await search("webhooks");
    await pressEnter();
    await search("webhooks list");
    await arriveLate(Response.json(INDEX));
    expect(hits()).toHaveLength(1);
    expect(state.push).not.toHaveBeenCalled();
  });

  it("opens the section with Enter when only a heading has the words", async () => {
    state.mobile = false;
    mount();
    act(() => field().focus());
    await search("delivery");
    await vi.waitFor(() => expect(hits()).toHaveLength(2));
    await pressEnter();
    expect(state.push).toHaveBeenCalledWith("/docs/webhooks#retries");
  });

  it("reads the index with the first letter, shows the pages in place of the list and says how many", async () => {
    state.mobile = false;
    mount();
    act(() => field().focus());

    await search("webhooks");
    await vi.waitFor(() => expect(hits()).toEqual(["/docs/webhooks", "/docs/openapi/listWebhooks"]));
    expect(status()).toBe("DocsSidebar.searchCount");
    expect(document.querySelector('aside a[href="/docs/mcp"]')).toBeNull();

    await search("delivery");
    expect(hits()).toEqual(["/docs/webhooks", "/docs/webhooks#retries"]);

    await search("invoice");
    expect([status(), hits()]).toEqual(["DocsSidebar.searchEmpty", []]);

    await search("");
    expect(status()).toBe("");
    expect(document.querySelector('aside a[href="/docs/mcp"]')).not.toBeNull();
  });

  it("opens the first page with Enter, closes the drawer of a phone and starts empty the next time", async () => {
    mount();
    openList();
    act(() => field().focus());
    await search("webhooks");
    await vi.waitFor(() => expect(hits()).toHaveLength(2));

    await pressEnter();
    expect(state.push).toHaveBeenCalledWith("/docs/webhooks");
    expect(linksInDrawer()).toHaveLength(0);

    openList();
    expect(field().value).toBe("");
  });

  it("does not take the cursor when the drawer of a phone opens, because the keyboard would cover the list", () => {
    mount();
    openList();
    expect(field()).not.toBeNull();
    expect(document.activeElement?.getAttribute("data-mobile")).toBe("true");
  });

  it("is a button while the list is folded to its icons, which unfolds it and puts the cursor into the field", () => {
    state.mobile = false;
    mount();
    openList();
    expect(field()).toBeNull();

    click([...document.querySelectorAll("button")].find((button) => button.textContent === "DocsSidebar.searchLabel"));
    expect(document.activeElement).toBe(field());
  });
});
