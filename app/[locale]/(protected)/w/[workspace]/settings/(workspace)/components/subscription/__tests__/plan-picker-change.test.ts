import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_PLAN_FIT_USAGE, type PlanFitUsage } from "@/core/commercial/plan-fit";

const harness = vi.hoisted(() => ({ fit: null as PlanFitUsage | null }));

vi.mock("next-intl", () => {
  const t = (key: string, values?: Record<string, unknown>) =>
    values
      ? `${key}(${Object.entries(values)
          .map(([name, value]) => `${name}=${String(value)}`)
          .join(",")})`
      : key;
  t.raw = () => [];
  return { useTranslations: () => t };
});
vi.mock("mobx-react-lite", () => ({ observer: <T>(component: T) => component }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ resolvedFormattingLanguageTag: "en", formatNumber: (value: number) => String(value) }),
}));
vi.mock("@/app/components/upsell/use-plan-fit", () => ({ usePlanFit: () => harness.fit }));

const { PlanPicker } = await import("../plan-picker");

function cardStart(markup: string, from: number): number {
  const attribute = markup.indexOf("data-plan=", from);
  return attribute === -1 ? -1 : markup.lastIndexOf("<div", attribute);
}

function card(markup: string, plan: string): string {
  const start = markup.lastIndexOf("<div", markup.indexOf(`data-plan="${plan}"`));
  const next = cardStart(markup, markup.indexOf(`data-plan="${plan}"`) + 1);
  return markup.slice(start, next === -1 ? undefined : next);
}

function render(currentPlan: "starter" | "pro" | "business" | "max") {
  return renderToStaticMarkup(createElement(PlanPicker, { onSelect: vi.fn(), currentPlan, checkoutSeats: 1 }));
}

beforeEach(() => {
  harness.fit = { ...EMPTY_PLAN_FIT_USAGE, members: 1 };
});

describe("PlanPicker for a running subscription", () => {
  it("marks the current plan and offers upgrades and downgrades on the others", () => {
    const markup = render("pro");

    expect(card(markup, "pro")).toContain('data-current="true"');
    expect(card(markup, "pro")).toContain("Subscription.currentPlan");
    expect(card(markup, "pro")).toContain("Subscription.picker.yourPlan");
    expect(card(markup, "pro")).toMatch(/<button[^>]* disabled=""/);
    expect(card(markup, "starter")).toContain("Subscription.picker.downgradeTo(plan=Subscription.planNames.starter)");
    expect(card(markup, "business")).toContain("Subscription.picker.upgradeTo(plan=Subscription.planNames.business)");
    expect(markup).not.toContain("Subscription.picker.choose");
  });

  it("keeps a downgrade available and says which connected accounts the lower plan disconnects", () => {
    harness.fit = { ...EMPTY_PLAN_FIT_USAGE, members: 1, connectedAccounts: 2, maxAccountsPerUser: 2 };

    const markup = render("business");
    const starter = card(markup, "starter");
    const pro = card(markup, "pro");

    expect(starter).not.toMatch(/<button[^>]* disabled=""/);
    expect(starter).toContain(
      "Subscription.picker.downgradeRemovesAccounts(plan=Subscription.planNames.starter,kept=0,connected=2)",
    );
    expect(pro).toContain(
      "Subscription.picker.downgradeRemovesAccounts(plan=Subscription.planNames.pro,kept=1,connected=2)",
    );
    expect(card(markup, "max")).not.toContain("downgradeRemovesAccounts");
  });

  it("warns that shared accounts become private below Business", () => {
    harness.fit = { ...EMPTY_PLAN_FIT_USAGE, members: 2, sharedAccounts: 1 };

    const markup = render("business");

    expect(card(markup, "pro")).toContain("Subscription.picker.downgradeUnsharesAccounts");
    expect(card(markup, "max")).not.toContain("downgradeUnsharesAccounts");
  });

  it("never marks the current plan as the recommended one", () => {
    const markup = renderToStaticMarkup(
      createElement(PlanPicker, { onSelect: vi.fn(), currentPlan: "starter", recommendedPlan: "starter" }),
    );

    expect(card(markup, "starter")).not.toContain("data-recommended");
  });

  it("says nothing about removals when the workspace fits the lower plan", () => {
    const starter = card(render("pro"), "starter");

    expect(starter).not.toContain("downgradeRemovesAccounts");
    expect(starter).not.toContain("downgradeUnsharesAccounts");
  });
});
