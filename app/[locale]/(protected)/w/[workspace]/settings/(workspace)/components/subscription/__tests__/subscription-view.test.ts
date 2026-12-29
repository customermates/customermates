import type { ComponentType, ReactNode } from "react";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma";

const harness = vi.hoisted(() => ({
  userCanManage: true,
  topBarActions: null as ReactNode,
}));

vi.mock("mobx-react-lite", () => ({
  observer: <T extends ComponentType<any>>(component: T) => component,
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("lucide-react", () => ({ LoaderCircle: () => null, Plus: () => null, RefreshCw: () => null }));
vi.mock("@/components/ui/button", () => ({
  buttonVariants: () => "",
  Button: ({ children, "aria-label": label }: { children: ReactNode; "aria-label"?: string }) =>
    createElement("button", { "aria-label": label }, children),
}));
vi.mock("@/core/errors/report-application-error", () => ({ runUserAction: vi.fn() }));
vi.mock("@/app/components/topbar-actions-context", () => ({
  useSetTopBarActions: (actions: ReactNode) => {
    harness.topBarActions = actions;
  },
}));
vi.mock("../subscription-panel", () => ({ SubscriptionPanel: () => null }));
vi.mock("../subscribe-manage-button", () => ({ SubscribeManageButton: () => null }));
vi.mock("@/core/stores/root-store.provider", () => ({
  useRootStore: () => ({
    subscriptionStore: { subscription: null, handleRefresh: vi.fn() },
    userStore: { can: () => harness.userCanManage },
  }),
}));

const { SubscriptionView } = await import("../subscription-view");

const subscription = (overrides: Partial<SubscriptionDto> = {}): SubscriptionDto => ({
  activeUsers: 3,
  currentPeriodEnd: null,
  hasBillingPortal: true,
  hasActiveSubscription: true,
  checkout: "none",
  onFreePlan: false,
  pausedMembers: 0,
  plan: SubscriptionPlan.pro,
  quantity: 3,
  status: SubscriptionStatus.active,
  trialEndDate: null,
  ...overrides,
});

function refreshShown(initialSubscription: SubscriptionDto) {
  renderToStaticMarkup(createElement(SubscriptionView, { initialSubscription, storage: null }));
  return renderToStaticMarkup(createElement("div", null, harness.topBarActions)).includes("Common.actions.refresh");
}

beforeEach(() => {
  harness.userCanManage = true;
  harness.topBarActions = null;
});

describe("SubscriptionView refresh action", () => {
  it("is offered to a member who can manage the company", () => {
    expect(refreshShown(subscription())).toBe(true);
  });

  it("is hidden from a member who cannot manage the company", () => {
    harness.userCanManage = false;

    expect(refreshShown(subscription())).toBe(false);
  });

  it("is hidden while the workspace has no Lemon Squeezy subscription to refresh", () => {
    expect(refreshShown(subscription({ hasActiveSubscription: false, hasBillingPortal: false }))).toBe(false);
    expect(
      refreshShown(
        subscription({ hasActiveSubscription: false, hasBillingPortal: false, status: SubscriptionStatus.pastDue }),
      ),
    ).toBe(false);
  });

  it("stays for a plan that has ended, which Lemon Squeezy may hold as paid again", () => {
    expect(refreshShown(subscription({ hasActiveSubscription: false, status: SubscriptionStatus.expired }))).toBe(true);
  });

  it("is hidden for an enterprise plan and during a trial", () => {
    expect(refreshShown(subscription({ plan: SubscriptionPlan.enterprise }))).toBe(false);
    expect(refreshShown(subscription({ status: SubscriptionStatus.trial }))).toBe(false);
  });
});
