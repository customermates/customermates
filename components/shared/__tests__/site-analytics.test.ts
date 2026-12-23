import type { ComponentProps } from "react";
import type { Analytics } from "@vercel/analytics/next";

import { renderToStaticMarkup } from "react-dom/server";
import { jsx } from "react/jsx-runtime";
import { describe, expect, it, vi } from "vitest";

type AnalyticsProps = ComponentProps<typeof Analytics>;

const state = vi.hoisted(() => ({ props: undefined as unknown }));

vi.mock("@vercel/analytics/next", () => ({
  Analytics: (props: unknown) => {
    state.props = props;
    return null;
  },
}));

import { SiteAnalytics } from "../site-analytics";

function counted(url: string): string | undefined {
  renderToStaticMarkup(jsx(SiteAnalytics, {}));
  const event = (state.props as AnalyticsProps).beforeSend?.({ type: "pageview", url });
  return event?.url;
}

describe("SiteAnalytics", () => {
  it("counts a visit with its campaign labels and without click ids or other parameters", () => {
    expect(
      counted(
        "https://example.com/de/lp/statt-excel?utm_source=google&utm_medium=cpc&utm_campaign=de-crm&gclid=Cj0Test&q=x#form",
      ),
    ).toBe("https://example.com/de/lp/statt-excel?utm_source=google&utm_medium=cpc&utm_campaign=de-crm");
  });

  it("drops a campaign label that is no plain text", () => {
    expect(counted("https://example.com/en?utm_source=person%40example.com")).toBe("https://example.com/en");
  });

  it("leaves an address without parameters alone", () => {
    expect(counted("https://example.com/en/pricing")).toBe("https://example.com/en/pricing");
  });
});
