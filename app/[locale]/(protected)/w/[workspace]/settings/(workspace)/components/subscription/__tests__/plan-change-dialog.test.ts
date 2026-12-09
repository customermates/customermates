import type { ComponentType, ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type DialogProps = {
  title: ReactNode;
  description: ReactNode;
  confirmLabel: ReactNode;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => unknown;
};

const harness = vi.hoisted(() => ({ dialog: null as DialogProps | null }));

const subscriptionStore = vi.hoisted(() => ({
  planChangeTarget: null as string | null,
  setPlanChangeTarget: vi.fn(),
  handleManageBilling: vi.fn(),
}));

vi.mock("mobx-react-lite", () => ({
  observer: <T extends ComponentType<any>>(component: T) => component,
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}(${Object.values(values).join(",")})` : key,
}));
vi.mock("@/components/modal/confirm-dialog", () => ({
  ConfirmDialog: (props: DialogProps) => {
    harness.dialog = props;
    return createElement("div", { "data-dialog": "" }, props.title, props.description, props.children);
  },
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ subscriptionStore }) }));

const { PlanChangeDialog } = await import("../plan-change-dialog");

beforeEach(() => {
  vi.clearAllMocks();
  harness.dialog = null;
  subscriptionStore.planChangeTarget = null;
});

describe("PlanChangeDialog", () => {
  it("shows nothing until a plan card was clicked", () => {
    expect(renderToStaticMarkup(createElement(PlanChangeDialog))).toBe("");
    expect(harness.dialog).toBeNull();
  });

  it("names the chosen plan and lists the three steps on Lemon Squeezy's page before leaving", () => {
    subscriptionStore.planChangeTarget = "Pro";

    const markup = renderToStaticMarkup(createElement(PlanChangeDialog));

    expect(markup).toContain("Subscription.change.title(Pro)");
    expect(markup).toContain("Subscription.change.where");
    expect(markup.match(/<li>/g)).toHaveLength(3);
    expect(markup.indexOf("Subscription.change.stepMenu")).toBeLessThan(
      markup.indexOf("Subscription.change.stepVariant(Pro)"),
    );
    expect(markup.indexOf("Subscription.change.stepVariant(Pro)")).toBeLessThan(
      markup.indexOf("Subscription.change.stepSave"),
    );
    expect(markup).toContain("Subscription.change.charge");
    expect(harness.dialog?.confirmLabel).toBe("Subscription.change.open");
  });

  it("opens the billing portal on confirmation and nothing on cancel", () => {
    subscriptionStore.planChangeTarget = "Starter";
    renderToStaticMarkup(createElement(PlanChangeDialog));

    harness.dialog?.onCancel();

    expect(subscriptionStore.setPlanChangeTarget).toHaveBeenCalledExactlyOnceWith(null);
    expect(subscriptionStore.handleManageBilling).not.toHaveBeenCalled();

    void harness.dialog?.onConfirm();

    expect(subscriptionStore.handleManageBilling).toHaveBeenCalledOnce();
  });
});
