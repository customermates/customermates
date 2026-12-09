import type { ReactNode } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type DialogProps = {
  open: boolean;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: ReactNode;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => unknown;
};

const harness = vi.hoisted(() => ({ dialog: null as DialogProps | null }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}(${Object.values(values).join(",")})` : key,
}));
vi.mock("@/components/modal/confirm-dialog", () => ({
  ConfirmDialog: (props: DialogProps) => {
    harness.dialog = props;
    return props.open ? createElement("div", null, props.title, props.description, props.children) : null;
  },
}));

const { PlanChangeDialog } = await import("../plan-change-dialog");

function render(plan: string | null, onCancel = vi.fn(), onOpen = vi.fn().mockResolvedValue(undefined)) {
  const markup = renderToStaticMarkup(createElement(PlanChangeDialog, { plan, onCancel, onOpen }));
  return { markup, onCancel, onOpen };
}

beforeEach(() => {
  harness.dialog = null;
});

describe("PlanChangeDialog", () => {
  it("stays closed until a plan card was clicked", () => {
    const { markup } = render(null);

    expect(markup).toBe("");
    expect(harness.dialog?.open).toBe(false);
  });

  it("names the chosen plan and lists the three steps on Lemon Squeezy's page in order", () => {
    const { markup } = render("Pro");

    expect(harness.dialog?.open).toBe(true);
    expect(markup).toContain("Subscription.change.title(Pro)");
    expect(markup).toContain("Subscription.change.where");
    expect(markup.match(/<li>/g)).toHaveLength(3);
    const order = ["stepMenu", "stepVariant(Pro)", "stepSave", "charge"].map((key) =>
      markup.indexOf(`Subscription.change.${key}`),
    );
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(harness.dialog?.confirmLabel).toBe("Subscription.change.open");
  });

  it("opens the billing portal only on confirmation", () => {
    const { onCancel, onOpen } = render("Starter");

    harness.dialog?.onCancel();

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();

    void harness.dialog?.onConfirm();

    expect(onOpen).toHaveBeenCalledOnce();
  });
});
