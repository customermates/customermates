import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { BaseDataViewStore } from "@/core/base/base-data-view.store";

import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("mobx-react-lite", () => ({ observer: <T,>(component: T) => component }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/shared/use-navigate-to-href", () => ({ useNavigateToHref: () => vi.fn() }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({ useHydratedIntlStore: () => ({}) }));

const request = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(request.headers) }));

import ProtectedLayout from "@/app/[locale]/(protected)/layout";

import { DataViewContent } from "../data-view-content";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

type Item = { id: string; name: string };

const screen = { wide: false };
const cells = { drawn: 0 };

const columnIds = ["name", "starts", "enabled"];
const columns: ColumnDef<Item>[] = columnIds.map((id) => ({
  id,
  header: id,
  cell: () => {
    cells.drawn += 1;
    return `${id} value`;
  },
}));

function list() {
  const ordered = columnIds.map((uid) => ({ uid }));
  const store = {
    primaryColumnId: "name",
    columnsDefinition: ordered,
    orderedColumns: ordered,
    visibleColumns: ordered,
    hiddenColumns: [],
    columnWidths: {},
    sortableColumnIds: new Set<string>(),
    items: Array.from({ length: 5 }, (_, index) => ({ id: `row-${index}`, name: `Row ${index}` })),
    isGrouped: false,
    isGroupCollapsed: () => false,
    supportsSelection: false,
    selectedIds: new Set<string>(),
    isItemSelectable: () => true,
  };
  return (
    <DataViewContent<Item>
      columns={columns}
      phoneRow={{ details: ["starts"], status: "enabled" }}
      store={store as unknown as BaseDataViewStore<Item>}
      view="table"
      onRowClick={() => undefined}
    />
  );
}

const shown = (page: HTMLElement) =>
  [page.querySelector("table") && "table", page.querySelector("[data-phone-rows]") && "phone rows"].filter(Boolean);

let root: Root | undefined;

/** Opens the list by a link: the server draws it for the device that asks, then the scripts start on a screen. */
async function openByLink({ phone, wide }: { phone: boolean; wide: boolean }) {
  request.headers = new Headers({ "sec-ch-ua-mobile": phone ? "?1" : "?0" });
  const page = document.createElement("div");
  document.body.append(page);
  const view: ReactNode = await ProtectedLayout({ children: list() });
  page.innerHTML = renderToString(view);
  const fromServer = shown(page);

  screen.wide = wide;
  cells.drawn = 0;
  const recoverable = vi.fn();
  act(() => {
    root = hydrateRoot(page, view, { onRecoverableError: recoverable });
  });
  expect(recoverable).not.toHaveBeenCalled();
  return { fromServer, afterwards: shown(page) };
}

describe("the first drawing of a list that is opened by a link", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    window.matchMedia = ((query: string) => ({
      get matches() {
        return screen.wide;
      },
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as never;
  });

  afterEach(() => {
    expect(console.error).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
  });

  it("holds the phone rows already on a phone, and the scripts keep them", async () => {
    expect(await openByLink({ phone: true, wide: false })).toEqual({
      fromServer: ["phone rows"],
      afterwards: ["phone rows"],
    });
  });

  it("holds the table on a computer and on a tablet", async () => {
    expect(await openByLink({ phone: false, wide: true })).toEqual({ fromServer: ["table"], afterwards: ["table"] });
  });

  it("leaves a narrow window on a computer as it was: the table first, then the real width", async () => {
    expect(await openByLink({ phone: false, wide: false })).toEqual({
      fromServer: ["table"],
      afterwards: ["phone rows"],
    });
  });

  it("goes by the real width as soon as the scripts run, also on a phone held sideways", async () => {
    expect(await openByLink({ phone: true, wide: true })).toEqual({
      fromServer: ["phone rows"],
      afterwards: ["table"],
    });
  });
});
