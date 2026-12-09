import { beforeEach, describe, expect, it, vi } from "vitest";

import { Action, Resource } from "@/generated/prisma";

import { createMockUser, createMockUserWithPermissions } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  createMockDiModule,
  MOCK_ZOD_MODULE,
  MOCK_PRISMA_DB_MODULE,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();
const mockGetSubscription = vi.fn();

vi.mock("@lemonsqueezy/lemonsqueezy.js", () => ({
  lemonSqueezySetup: vi.fn(),
  getSubscription: (...args: unknown[]) => mockGetSubscription(...args),
}));
vi.mock("@/env", () => ({
  env: {
    ...MOCK_ENV_MODULE.env,
    LEMONSQUEEZY_API_KEY: "test-api-key",
    LEMONSQUEEZY_STORE_ID: "store-1",
    LEMONSQUEEZY_VARIANT_ID_STARTER: "2001",
    LEMONSQUEEZY_VARIANT_ID_PRO: "2002",
    LEMONSQUEEZY_VARIANT_ID_BUSINESS: "2003",
    LEMONSQUEEZY_VARIANT_ID_MAX: "2004",
  },
}));
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve({ raw: (key: string) => key }),
}));

const { GetBillingPortalUrlInteractor } = await import("../get-billing-portal-url.interactor");
const { SubscriptionService } = await import("../subscription.service");
const { runWithTenant } = await import("@/core/decorators/tenant-context");
const { lemonSqueezySubscriptionAttributes } = await import("@/tests/helpers/lemonsqueezy-subscription");

const PAYER_EMAIL = "accounts@payer.example";

function providerAttributes(payerEmail: string = PAYER_EMAIL) {
  return lemonSqueezySubscriptionAttributes({
    subscriptionId: "123456789",
    itemId: 987654321,
    storeId: 1,
    storeOrigin: "https://customermates.lemonsqueezy.com",
    variantId: 2001,
    variantName: "Starter",
    quantity: 1,
    customer: { name: "Paying Customer", email: payerEmail },
  });
}

function make(
  stored: { plan?: string; lemonSqueezyId?: string | null } = {},
  attributes: Record<string, unknown> = providerAttributes(),
) {
  const repo = {
    getSubscriptionOrThrow: vi.fn().mockResolvedValue({ plan: "starter", lemonSqueezyId: "123456789", ...stored }),
  };
  mockGetSubscription.mockResolvedValue({
    error: null,
    data: { data: { type: "subscriptions", id: "123456789", attributes } },
  });

  return new GetBillingPortalUrlInteractor(repo as never, new SubscriptionService({} as never));
}

function memberWith(actions: Action[], email: string) {
  return {
    ...createMockUserWithPermissions(actions.map((action) => ({ resource: Resource.company, action }))),
    id: mockUser.id,
    companyId: mockUser.companyId,
    email,
  };
}

const admin = (email: string) => memberWith([Action.readOwn, Action.update], email);
const readOnlyMember = () => memberWith([Action.readOwn, Action.readAll], "member@workspace.example");

const unavailable = { ok: false, error: { issues: [{ params: { error: "billingPortalUnavailable" } }] } };

beforeEach(() => vi.clearAllMocks());

describe("GetBillingPortalUrlInteractor, who may open the provider's pages", () => {
  const cases = [
    ["the admin who signed up with the paying address", PAYER_EMAIL],
    ["an admin who paid under another address than the app login", "tech@workspace.example"],
    ["a second admin who never paid", "colleague@workspace.example"],
  ] as const;

  it.each(cases)("sends %s to the signed change-plan page of this subscription", async (_, email) => {
    const attributes = providerAttributes();
    const interactor = make({}, attributes);

    const result = await runWithTenant(admin(email), () => interactor.invoke({ purpose: "changePlan" }));

    expect(result).toEqual({ ok: true, data: { url: attributes.urls.customer_portal_update_subscription } });
    expect(mockGetSubscription).toHaveBeenCalledExactlyOnceWith("123456789");
  });

  it.each(cases)("sends %s to the signed portal for card, invoices and cancelling", async (_, email) => {
    const attributes = providerAttributes();
    const interactor = make({}, attributes);

    const result = await runWithTenant(admin(email), () => interactor.invoke({ purpose: "manage" }));

    expect(result).toEqual({ ok: true, data: { url: attributes.urls.customer_portal } });
  });

  it("opens the portal when no purpose is given", async () => {
    const attributes = providerAttributes();
    const interactor = make({}, attributes);

    await expect(runWithTenant(admin("tech@workspace.example"), () => interactor.invoke())).resolves.toEqual({
      ok: true,
      data: { url: attributes.urls.customer_portal },
    });
  });

  it("never returns the payer's address or any other field of the provider's subscription", async () => {
    const interactor = make();

    const result = await runWithTenant(admin("tech@workspace.example"), () =>
      interactor.invoke({ purpose: "changePlan" }),
    );

    expect(Object.keys((result as { data: object }).data)).toEqual(["url"]);
    expect(JSON.stringify(result)).not.toContain(PAYER_EMAIL);
  });

  it.each(["manage", "changePlan"] as const)(
    "refuses a member without the right to manage the company for %s, before the provider is asked",
    async (purpose) => {
      const interactor = make();

      await expect(runWithTenant(readOnlyMember(), () => interactor.invoke({ purpose }))).rejects.toThrow(
        /update on company/,
      );
      expect(mockGetSubscription).not.toHaveBeenCalled();
    },
  );
});

describe("GetBillingPortalUrlInteractor, when no page can be opened", () => {
  it.each(["manage", "changePlan"] as const)(
    "rejects %s when the provider sends no such page, instead of another page",
    async (purpose) => {
      const attributes = providerAttributes();
      const missing = purpose === "manage" ? "customer_portal" : "customer_portal_update_subscription";
      const interactor = make({}, { ...attributes, urls: { ...attributes.urls, [missing]: null } });

      const result = await runWithTenant(admin(PAYER_EMAIL), () => interactor.invoke({ purpose }));

      expect(result).toMatchObject(unavailable);
      expect(result).not.toHaveProperty("data");
    },
  );

  it("rejects when the provider sends no pages at all", async () => {
    const interactor = make({}, { ...providerAttributes(), urls: null });

    await expect(
      runWithTenant(admin(PAYER_EMAIL), () => interactor.invoke({ purpose: "changePlan" })),
    ).resolves.toMatchObject(unavailable);
  });

  it("rejects an enterprise plan before calling the billing provider", async () => {
    const interactor = make({ plan: "enterprise" });

    await expect(
      runWithTenant(admin(PAYER_EMAIL), () => interactor.invoke({ purpose: "changePlan" })),
    ).resolves.toMatchObject(unavailable);
    expect(mockGetSubscription).not.toHaveBeenCalled();
  });

  it("rejects a workspace without a billing subscription before calling the billing provider", async () => {
    const interactor = make({ lemonSqueezyId: null });

    await expect(
      runWithTenant(admin(PAYER_EMAIL), () => interactor.invoke({ purpose: "manage" })),
    ).resolves.toMatchObject(unavailable);
    expect(mockGetSubscription).not.toHaveBeenCalled();
  });

  it("rejects an unknown purpose before calling the billing provider", async () => {
    const interactor = make();

    const result = await runWithTenant(admin(PAYER_EMAIL), () => interactor.invoke({ purpose: "cancel" } as never));

    expect(result).toMatchObject({ ok: false });
    expect(mockGetSubscription).not.toHaveBeenCalled();
  });
});
