import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ResponsiveComparisonTable } from "../responsive-comparison-table";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const COLUMNS = [
  { key: "free", header: "Free" },
  { key: "pro", header: "Pro", featured: true },
];
const SECTIONS = [
  { phoneTitle: "Price & users", rows: [{ label: "Records", values: ["250", "Unlimited"] }] },
  { title: "Messaging", rows: [{ label: "Accounts", values: ["0", "1"] }] },
];

function render(sectionsClosedOnPhone: boolean) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <ResponsiveComparisonTable columns={COLUMNS} sections={SECTIONS} sectionsClosedOnPhone={sectionsClosedOnPhone} />,
  );
  return host;
}

describe("a comparison on a phone", () => {
  it("closes every group and keeps the values of all plans in the HTML of the server", () => {
    const comparison = render(true);
    const groups = [...comparison.querySelectorAll("[data-comparison-mobile] > details")] as HTMLDetailsElement[];

    expect(groups.map((group) => [group.open, group.querySelector("summary")?.textContent])).toEqual([
      [false, "Price & users"],
      [false, "Messaging"],
    ]);
    expect(groups.map((group) => [...group.querySelectorAll("dl > div")].map((plan) => plan.textContent))).toEqual([
      ["Free250", "ProUnlimited"],
      ["Free0", "Pro1"],
    ]);
    expect(comparison.querySelector("table")?.textContent).not.toContain("Price & users");
  });

  it("shows all groups open where nothing asks for closed ones", () => {
    const comparison = render(false);

    expect(comparison.querySelectorAll("details")).toHaveLength(0);
    expect(comparison.querySelectorAll("[data-comparison-mobile] dl")).toHaveLength(2);
  });
});
