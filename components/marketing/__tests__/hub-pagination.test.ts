import type { ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/shared/app-link", () => ({
  AppLink: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children),
}));

import { HubPagination } from "../hub-pagination";

function hiddenOnPhones(page: number, pageCount: number) {
  const html = renderToStaticMarkup(
    createElement(HubPagination, {
      basePath: "/blog",
      label: "Pages",
      nextLabel: "Next page",
      page,
      pageCount,
      previousLabel: "Previous page",
    }),
  );
  return html.split("<li").filter((item) => item.includes("max-sm:hidden")).length;
}

describe("the page numbers on a phone", () => {
  it("stay on the first and on the last page, where one direction leaves them room", () => {
    expect(hiddenOnPhones(1, 3)).toBe(0);
    expect(hiddenOnPhones(4, 4)).toBe(0);
    expect(hiddenOnPhones(2, 2)).toBe(0);
  });

  it("give way between both directions, except the page itself", () => {
    expect(hiddenOnPhones(2, 3)).toBe(2);
  });
});
