import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TocDisclosure } from "../toc-disclosure";

import de from "@/i18n/locales/de.json";

const ITEMS = [
  { depth: 2, title: "Kurz gesagt", url: "#kurz-gesagt" },
  { depth: 3, title: "Was es kostet", url: "#was-es-kostet" },
  { depth: 2, title: "Fazit", url: "#fazit" },
];

function render(items: typeof ITEMS) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={{ Common: de.Common }} timeZone="Europe/Berlin">
      <TocDisclosure items={items} />
    </NextIntlClientProvider>,
  );
  return host;
}

describe("the contents of a page on a phone", () => {
  it("is closed and holds every link of the contents in the HTML of the server", () => {
    const host = render(ITEMS);
    const disclosure = host.querySelector("details");

    expect(disclosure?.open).toBe(false);
    expect(disclosure?.querySelector("summary")?.textContent).toBe("Auf dieser Seite");
    expect(
      [...host.querySelectorAll("nav a")].map((link) => ({
        title: link.textContent,
        url: link.getAttribute("href"),
      })),
    ).toEqual(ITEMS.map(({ title, url }) => ({ title, url })));
  });

  it("starts the title of an article and its sections at the same edge, as on a computer", () => {
    const host = render([{ depth: 1, title: "Titel", url: "#titel" }, ...ITEMS]);
    const [title, section, part, last] = [...host.querySelectorAll("nav a")].map((link) => link.className);

    expect(section).toBe(title);
    expect(last).toBe(title);
    expect(part).not.toBe(section);
  });

  it("is left out on a page without headings", () => {
    expect(render([]).innerHTML).toBe("");
  });
});
