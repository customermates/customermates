import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ComparisonTable } from "../comparison-table";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

describe("a table with nothing to compare against", () => {
  it("shows one column of values and does not name it again on every row of a phone", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <ComparisonTable
        sections={[{ title: "Terms", features: [{ name: "Commission rate", source: "35%" }] }]}
        title="Terms of the program"
      />,
    );

    expect(host.querySelectorAll("table thead th")).toHaveLength(2);
    expect(host.querySelectorAll("[data-comparison-mobile] dl")).toHaveLength(0);
    expect(host.querySelector("[data-comparison-mobile] li")?.textContent).toBe("Commission rate35%");
  });
});

describe("the values of a comparison", () => {
  it("says yes and no in words beside the check mark and the cross", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <ComparisonTable
        competitorName="Other"
        sections={[{ title: "Terms", features: [{ name: "Self-hosting", source: true, competitor: false }] }]}
        title="Compared"
      />,
    );
    const cells = [...host.querySelectorAll("table tbody tr:last-child td")];

    expect(cells.map((cell) => cell.textContent)).toEqual(["Common.ariaLabels.yes", "Common.ariaLabels.no"]);
    expect(cells.map((cell) => cell.querySelector("svg")?.getAttribute("aria-hidden"))).toEqual(["true", "true"]);
  });

  it("stops at a row that lacks a value instead of showing an empty cell", () => {
    expect(() =>
      renderToStaticMarkup(
        <ComparisonTable
          competitorName="Other"
          sections={[{ title: "Terms", features: [{ name: "Commission rate", source: "35%" }] }]}
          title="Compared"
        />,
      ),
    ).toThrow('The row "Commission rate" has no value for Other.');
  });
});
