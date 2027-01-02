import type { ComponentProps, MouseEvent, ReactNode } from "react";
import type { ConfigureGraphAccounts } from "../configure-graph";

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCrmPreset, presetId } from "@/features/records/crm-preset";

type LinkProps = { href: string; onClick: (event: MouseEvent) => void; children: ReactNode };

const links = vi.hoisted(() => [] as Array<Pick<LinkProps, "href" | "onClick">>);

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join("|")}` : key,
}));
vi.mock("@/i18n/navigation", () => ({
  IntlLink: ({ href, onClick, children, ...props }: LinkProps & ComponentProps<"a">) => {
    links.push({ href, onClick });
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  },
}));

import { ConfigureLists } from "../configure-lists";

const company = "6487f9fb-7b10-439a-b783-9d3da8184b14";
const id = (key: string) => presetId(company, key);
const preset = createCrmPreset(company);
const model = {
  ...preset,
  types: preset.types.map((type) => (type.id === id("task") ? { ...type, navigationVisible: false } : type)),
};
const account = {
  id: "1",
  provider: "GOOGLE",
  status: "active",
  address: "info@example.com",
  hasMessaging: true,
  hasCalendar: true,
  linkedinProducts: [],
};

function render(accounts: ConfigureGraphAccounts = { state: "unavailable" }) {
  const onSelectList = vi.fn();
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <ConfigureLists accounts={accounts} model={model} onSelectList={onSelectList} />,
  );
  const row = (key: string) => host.querySelector(`[data-configure-list="${id(key)}"]`);
  return { host, onSelectList, row };
}

const click = (changes: Partial<MouseEvent> = {}) => {
  const prevented = vi.fn();
  return { event: { button: 0, preventDefault: prevented, ...changes } as unknown as MouseEvent, prevented };
};

describe("data model on a phone", () => {
  beforeEach(() => {
    links.length = 0;
  });

  it("shows every list with its number of fields and the lists it is connected with", () => {
    const { host, row } = render();
    const fields = model.fields.filter((field) => field.typeId === id("lineItem")).length;

    expect([...host.querySelectorAll("[data-configure-list-name]")].map((name) => name.textContent)).toEqual([
      "Contacts",
      "Organizations",
      "Deals",
      "Line items",
      "Services",
      "Tasks",
    ]);
    expect(row("lineItem")?.textContent).toContain(`RecordModel.fieldCount:${fields}`);
    expect(row("lineItem")?.textContent).toContain("RecordModel.relationships Deals, Services");
  });

  it("sets a sub-list in below its parent and marks a list that the navigation hides", () => {
    const { row } = render();

    expect(row("deal")?.nextElementSibling).toBe(row("lineItem"));
    expect(row("lineItem")?.className).not.toBe(row("deal")?.className);
    expect(row("task")?.textContent).toContain("RecordModel.hiddenList");
    expect(row("lineItem")?.textContent).not.toContain("RecordModel.hiddenList");
  });

  it("opens a list with a tap and leaves a click with a modifier to the browser", () => {
    const { onSelectList } = render();
    const deal = links.find((link) => link.href === `/configure?typeId=${id("deal")}`);
    const tap = click();
    deal?.onClick(tap.event);
    expect(tap.prevented).toHaveBeenCalled();
    expect(onSelectList).toHaveBeenCalledExactlyOnceWith(id("deal"));

    const newTab = click({ metaKey: true });
    deal?.onClick(newTab.event);
    expect(newTab.prevented).not.toHaveBeenCalled();
    expect(onSelectList).toHaveBeenCalledOnce();
  });

  it("keeps the way to the connected accounts that the map shows as a card", () => {
    expect(render().host.textContent).not.toContain("RecordModel.graph");
    expect(render({ state: "available", accounts: [account] }).host.textContent).toContain(
      "RecordModel.graph.accounts1 RecordModel.graph.accountUnit:1",
    );
    expect(links.at(-1)?.href).toBe("/settings/connections");
    expect(render({ state: "available", accounts: [] }).host.textContent).toContain("RecordModel.graph.connectTitle");
    expect(links.at(-1)?.href).toBe("/settings/connections");
    const locked = render({ state: "locked" }).host.textContent;
    expect(locked).toContain("MessagingUpsell.cta");
    expect(locked).not.toContain("RecordModel.graph.connectTitle");
    expect(links.at(-1)?.href).toMatch(/^\/settings\/billing/);
  });
});
