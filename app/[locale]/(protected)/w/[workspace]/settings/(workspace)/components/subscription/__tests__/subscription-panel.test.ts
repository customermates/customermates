import type { ComponentType, ReactNode } from "react";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

const harness = vi.hoisted(() => ({
  outputs: [] as Array<{ description?: ReactNode; help?: ReactNode; label: string; children: ReactNode }>,
  planPickerRenders: 0,
  planPickerSelect: null as ((offer: { plan: string; cadence: string }, planName: string) => void) | null,
  planChangeDialog: null as { plan: string | null; onCancel: () => void; onOpen: () => Promise<void> } | null,
  translationCalls: [] as Array<{ key: string; values?: Record<string, string | number> }>,
  userCanManage: true,
}));

const subscriptionStore = vi.hoisted(() => ({
  subscription: null as SubscriptionDto | null,
  handleSubscribe: vi.fn(),
  handleAbandon: vi.fn(),
  reloadSubscription: vi.fn(),
  setSubscription: vi.fn(),
  handleManageBilling: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("mobx-react-lite", () => ({
  observer: <T extends ComponentType<any>>(component: T) => component,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string | number>) => {
    harness.translationCalls.push({ key, values });
    return key;
  },
}));

vi.mock("@/components/chip/app-chip", () => ({
  AppChip: ({ children }: { children: ReactNode }) => createElement("span", null, children),
}));
vi.mock("@/components/forms/form-output-field", () => ({
  FormOutputField: (props: { description?: ReactNode; help?: ReactNode; label: string; children: ReactNode }) => {
    harness.outputs.push(props);
    return createElement("div", { "data-output": props.label }, props.children);
  },
}));
vi.mock("@/components/shared/alert", () => ({ Alert: () => null }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    loadingOverlayStore: { isLoading: false },
    subscriptionStore,
    userStore: { can: () => harness.userCanManage },
  }),
}));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({
    formatDescriptiveLongDate: (value: Date) => `date:${value.toISOString()}`,
    formatFileSize: (bytes: number) => `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB`,
    formatNumber: (value: number) => String(value),
    formattingLocale: "en-GB",
  }),
}));
vi.mock("../plan-picker", () => ({
  PlanPicker: (props: { onSelect: NonNullable<typeof harness.planPickerSelect> }) => {
    harness.planPickerRenders += 1;
    harness.planPickerSelect = props.onSelect;
    return null;
  },
}));
vi.mock("../plan-change-dialog", () => ({
  PlanChangeDialog: (props: NonNullable<typeof harness.planChangeDialog>) => {
    harness.planChangeDialog = props;
    return null;
  },
}));

import { SubscriptionPanel } from "../subscription-panel";

beforeEach(() => {
  harness.outputs.length = 0;
  harness.planPickerRenders = 0;
  harness.planPickerSelect = null;
  harness.planChangeDialog = null;
  subscriptionStore.handleManageBilling.mockClear();
  subscriptionStore.handleSubscribe.mockClear();
  harness.translationCalls.length = 0;
  harness.userCanManage = true;
  subscriptionStore.subscription = null;
});

describe("SubscriptionPanel read-only fields", () => {
  it("uses shared outputs and explains the provider-managed values and their change paths", () => {
    const initialSubscription: SubscriptionDto = {
      activeUsers: 3,
      currentPeriodEnd: new Date("2026-09-30T00:00:00.000Z"),
      hasBillingPortal: true,
      hasActiveSubscription: true,
      checkout: "none",
      onFreePlan: false,
      pausedMembers: 0,
      plan: SubscriptionPlan.pro,
      quantity: 4,
      status: SubscriptionStatus.trial,
      trialEndDate: new Date("2026-09-01T00:00:00.000Z"),
    };

    const markup = renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription, storage: null }));

    expect(markup).toContain("date:2026-09-01T00:00:00.000Z");
    expect(markup).toContain("date:2026-09-30T00:00:00.000Z");
    expect(harness.outputs.map(({ label }) => label)).toEqual([
      "Subscription.plan",
      "Subscription.trialEnds",
      "Subscription.currentPeriodEnd",
      "Subscription.quantity",
    ]);
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.change.notActive",
      values: { billing: "Subscription.manageWithLemonSqueezy" },
    });
    expect(harness.translationCalls.some(({ key }) => key === "Subscription.fieldHelp.planManage")).toBe(false);
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.currentPeriodEndManage",
      values: { billing: "Subscription.manageWithLemonSqueezy" },
    });
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.trialEndsManage",
      values: { billing: "Subscription.manageWithLemonSqueezy" },
    });
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.quantity",
      values: { members: "SettingsNav.members" },
    });
    expect(harness.outputs.at(-1)?.description).toBe("Subscription.seatBillingNote");
  });

  it("shows the workspace file storage against its limit and hides it without one", () => {
    const initialSubscription: SubscriptionDto = {
      activeUsers: 3,
      checkout: "none",
      onFreePlan: false,
      pausedMembers: 0,
      currentPeriodEnd: null,
      hasBillingPortal: false,
      hasActiveSubscription: true,
      plan: SubscriptionPlan.business,
      quantity: 3,
      status: SubscriptionStatus.active,
      trialEndDate: null,
    };
    const storage = { usedBytes: 1.25 * 1024 ** 3, limitBytes: 60 * 1024 ** 3 };

    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription, storage }));

    expect(harness.outputs.map(({ label }) => label)).toEqual([
      "Subscription.plan",
      "Subscription.quantity",
      "Subscription.fileStorage",
    ]);
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fileStorageUsage",
      values: { used: "1.3 GB", limit: "60 GB" },
    });

    harness.outputs.length = 0;
    renderToStaticMarkup(
      createElement(SubscriptionPanel, {
        initialSubscription: { ...initialSubscription, plan: SubscriptionPlan.enterprise },
        storage,
      }),
    );
    expect(harness.outputs.map(({ label }) => label)).toEqual(["Subscription.plan", "Subscription.fileStorage"]);

    harness.outputs.length = 0;
    renderToStaticMarkup(
      createElement(SubscriptionPanel, { initialSubscription, storage: { usedBytes: 10, limitBytes: null } }),
    );
    expect(harness.outputs.map(({ label }) => label)).not.toContain("Subscription.fileStorage");
  });

  it("only references the plan picker when it is available", () => {
    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription: null, storage: null }));

    expect(harness.translationCalls).toContainEqual({ key: "Subscription.fieldHelp.planPicker", values: undefined });
    expect(harness.translationCalls.some(({ key }) => key === "Subscription.fieldHelp.planManage")).toBe(false);
    expect(harness.planPickerRenders).toBe(1);
  });

  it("hides checkout and uses administrator guidance for a read-only workspace", () => {
    harness.userCanManage = false;

    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription: null, storage: null }));

    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.planReadOnly",
      values: undefined,
    });
    expect(harness.translationCalls.some(({ key }) => key === "Subscription.fieldHelp.planPicker")).toBe(false);
    expect(harness.planPickerRenders).toBe(0);
  });

  it("uses administrator guidance when billing management is unavailable", () => {
    harness.userCanManage = false;

    renderToStaticMarkup(
      createElement(SubscriptionPanel, {
        initialSubscription: {
          activeUsers: 3,
          currentPeriodEnd: new Date("2026-09-30T00:00:00.000Z"),
          hasBillingPortal: true,
          hasActiveSubscription: true,
          checkout: "none",
          onFreePlan: false,
          pausedMembers: 0,
          plan: SubscriptionPlan.pro,
          quantity: 4,
          status: SubscriptionStatus.active,
          trialEndDate: null,
        },
        storage: null,
      }),
    );

    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.planReadOnly",
      values: undefined,
    });
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.currentPeriodEndReadOnly",
      values: undefined,
    });
  });

  it("uses support guidance for the billing period when an administrator has no billing subscription", () => {
    renderToStaticMarkup(
      createElement(SubscriptionPanel, {
        initialSubscription: {
          activeUsers: 3,
          currentPeriodEnd: new Date("2026-09-30T00:00:00.000Z"),
          hasBillingPortal: false,
          hasActiveSubscription: false,
          checkout: "none",
          onFreePlan: false,
          pausedMembers: 0,
          plan: SubscriptionPlan.pro,
          quantity: 4,
          status: SubscriptionStatus.expired,
          trialEndDate: null,
        },
        storage: null,
      }),
    );

    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.planPicker",
      values: undefined,
    });
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.fieldHelp.currentPeriodEndUnavailable",
      values: undefined,
    });
  });
});

describe("SubscriptionPanel plan selection", () => {
  const unpaid = (checkout: SubscriptionDto["checkout"]): SubscriptionDto => ({
    activeUsers: 2,
    currentPeriodEnd: null,
    hasBillingPortal: false,
    hasActiveSubscription: false,
    checkout,
    onFreePlan: false,
    pausedMembers: 0,
    plan: SubscriptionPlan.pro,
    quantity: null,
    status: SubscriptionStatus.trial,
    trialEndDate: new Date("2026-10-20T00:00:00.000Z"),
  });

  it("offers the plans to a billing manager when no checkout was started", () => {
    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription: unpaid("none"), storage: null }));

    expect(harness.planPickerRenders).toBe(1);
  });

  it("shows that the payment is being processed instead of the plans while a checkout is pending", () => {
    const markup = renderToStaticMarkup(
      createElement(SubscriptionPanel, { initialSubscription: unpaid("pending"), storage: null }),
    );

    expect(harness.planPickerRenders).toBe(0);
    expect(markup).toContain("CheckoutPending.title");
    expect(markup).toContain("CheckoutPending.abandon");
  });

  it("brings the plans back once the pending payment is overdue", () => {
    const markup = renderToStaticMarkup(
      createElement(SubscriptionPanel, { initialSubscription: unpaid("overdue"), storage: null }),
    );

    expect(harness.planPickerRenders).toBe(1);
    expect(markup).not.toContain("CheckoutPending.title");
  });

  const paying = (overrides: Partial<SubscriptionDto> = {}): SubscriptionDto => ({
    activeUsers: 1,
    currentPeriodEnd: new Date("2026-12-23T00:00:00.000Z"),
    hasBillingPortal: true,
    hasActiveSubscription: true,
    checkout: "none",
    onFreePlan: false,
    pausedMembers: 0,
    plan: SubscriptionPlan.starter,
    quantity: 1,
    status: SubscriptionStatus.active,
    trialEndDate: null,
    ...overrides,
  });

  it("offers a paying workspace's administrator the plans to upgrade or downgrade", () => {
    const markup = renderToStaticMarkup(
      createElement(SubscriptionPanel, { initialSubscription: paying(), storage: null }),
    );

    expect(harness.planPickerRenders).toBe(1);
    expect(markup).toContain('id="settings-billing-plan-change"');
    expect(harness.translationCalls).toContainEqual({ key: "Subscription.fieldHelp.planManage", values: undefined });
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.change.billingNote",
      values: { billing: "Subscription.manageWithLemonSqueezy" },
    });
  });

  it("keeps the steps closed until a card is picked, and a picked card starts no checkout and opens no page", () => {
    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription: paying(), storage: null }));

    expect(harness.planChangeDialog?.plan).toBeNull();

    harness.planPickerSelect?.({ plan: "pro", cadence: "monthly" }, "Pro");

    expect(subscriptionStore.handleSubscribe).not.toHaveBeenCalled();
    expect(subscriptionStore.handleManageBilling).not.toHaveBeenCalled();
  });

  it("opens the billing portal when the steps are confirmed", async () => {
    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription: paying(), storage: null }));

    await harness.planChangeDialog?.onOpen();

    expect(subscriptionStore.handleManageBilling).toHaveBeenCalledOnce();
  });

  it("renders no steps dialog where no plan change is offered", () => {
    renderToStaticMarkup(
      createElement(SubscriptionPanel, {
        initialSubscription: paying({ status: SubscriptionStatus.pastDue }),
        storage: null,
      }),
    );

    expect(harness.planChangeDialog).toBeNull();
  });

  it("does not offer a plan change while the subscription is past due", () => {
    const markup = renderToStaticMarkup(
      createElement(SubscriptionPanel, {
        initialSubscription: paying({ status: SubscriptionStatus.pastDue }),
        storage: null,
      }),
    );

    expect(harness.planPickerRenders).toBe(0);
    expect(markup).not.toContain('id="settings-billing-plan-change"');
    expect(harness.translationCalls).toContainEqual({
      key: "Subscription.change.notActive",
      values: { billing: "Subscription.manageWithLemonSqueezy" },
    });
  });

  it("never offers a plan change on Enterprise or to a member who cannot manage billing", () => {
    renderToStaticMarkup(
      createElement(SubscriptionPanel, {
        initialSubscription: paying({ plan: SubscriptionPlan.enterprise }),
        storage: null,
      }),
    );
    harness.userCanManage = false;
    renderToStaticMarkup(createElement(SubscriptionPanel, { initialSubscription: paying(), storage: null }));

    expect(harness.planPickerRenders).toBe(0);
  });

  it("shows neither the plans nor the notice to a member who cannot manage billing", () => {
    harness.userCanManage = false;

    const markup = renderToStaticMarkup(
      createElement(SubscriptionPanel, { initialSubscription: unpaid("pending"), storage: null }),
    );

    expect(harness.planPickerRenders).toBe(0);
    expect(markup).not.toContain("CheckoutPending.title");
  });
});
