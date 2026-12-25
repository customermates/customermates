import type { ComponentProps } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MarketingSection } from "../marketing-section";

function paddingClasses(props: ComponentProps<typeof MarketingSection>): string[] {
  const html = renderToStaticMarkup(createElement(MarketingSection, props));
  const className = /<section class="([^"]*)"/u.exec(html)?.[1] ?? "";

  return className.split(" ").filter((name) => /^(?:sm:)?p[bty]?-/u.test(name));
}

describe("MarketingSection", () => {
  it("keeps its full space above unless a page asks for less", () => {
    expect(paddingClasses({})).toEqual([]);
    expect(paddingClasses({ spaceTop: "small" })).toEqual(["pt-6", "sm:pt-8"]);
    expect(paddingClasses({ spaceTop: "none" })).toEqual(["pt-0"]);
  });
});
