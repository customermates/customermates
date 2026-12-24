import type { ComponentProps } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../app-modal", () => ({
  AppModalTitle: (props: ComponentProps<"h2">) => createElement("h2", { ...props, "data-slot": "dialog-title" }),
}));

import { AppModalHeading } from "../app-modal-heading";

describe("AppModalHeading", () => {
  it("shows the name of the thing as the title of the dialog and its kind in a line below", () => {
    const html = renderToStaticMarkup(createElement(AppModalHeading, { title: "Sales team", kind: "Role" }));

    expect(html).toMatch(/<h2[^>]*data-slot="dialog-title"[^>]*>Sales team<\/h2><p[^>]*>Role<\/p>/);
  });

  it("shows the title alone for a new thing", () => {
    for (const kind of [undefined, ""]) {
      const html = renderToStaticMarkup(createElement(AppModalHeading, { title: "New role", kind }));

      expect(html).toMatch(/<h2[^>]*>New role<\/h2>/);
      expect(html).not.toContain("<p");
    }
  });
});
