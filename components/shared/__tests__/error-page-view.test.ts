import type { ComponentProps } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ErrorPageView } from "../error-page-view";

const TEXTS = { title: "Something went wrong", subtitle: "The page did not load.", body: "Please try again." };
const BACK = { backHref: "/", backLabel: "Back" };
const RETRY = { retryLabel: "Try again", onRetry: vi.fn() };

function actions(props: Partial<ComponentProps<typeof ErrorPageView>>) {
  const markup = renderToStaticMarkup(createElement(ErrorPageView, { ...TEXTS, ...props }));
  return [...markup.matchAll(/data-variant="(\w+)"[^>]*>([^<]*)</g)].map(([, variant, label]) => ({ variant, label }));
}

describe("ErrorPageView", () => {
  it("offers another try first and the way back beside it, none of them in the colour for deleting", () => {
    expect(actions({ ...BACK, ...RETRY })).toEqual([
      { variant: "default", label: "Try again" },
      { variant: "secondary", label: "Back" },
    ]);
  });

  it("makes the only action the main one", () => {
    expect(actions(BACK)).toEqual([{ variant: "default", label: "Back" }]);
    expect(actions(RETRY)).toEqual([{ variant: "default", label: "Try again" }]);
  });
});
