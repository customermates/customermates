import { describe, it, expect, vi, beforeEach } from "vitest";
import { MOCK_ENV_MODULE } from "@/tests/helpers/interactor-test-setup";

vi.mock("@/env", () => ({
  env: { ...MOCK_ENV_MODULE.env, APP_MODE: "cloud" },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
  getLocale: () => Promise.resolve("en"),
}));

import { EntitlementService } from "../entitlement.service";
import { serializeInteractorFailure } from "@/core/validation/validation.utils";

const ACTIVE_TRIAL = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const EXPIRED_TRIAL = new Date(Date.now() - 24 * 60 * 60 * 1000);

function makeService(subscription: {
  status: string;
  trialEndDate: Date | null;
  plan: string;
  currentPeriodEnd?: Date | null;
}) {
  const findSubscription = vi.fn().mockResolvedValue(subscription);
  return {
    service: new EntitlementService({ findSubscription } as never),
    findSubscription,
  };
}

function denialCode(denied: { code: string } | null): unknown {
  if (!denied) throw new Error("expected a denial");
  return denied.code;
}

describe('EntitlementService.require("messaging")', () => {
  beforeEach(() => vi.clearAllMocks());

  it("denies starter with messagingRequiresPro", async () => {
    const { service } = makeService({
      status: "active",
      trialEndDate: null,
      plan: "starter",
    });
    const denied = await service.require("messaging");
    expect(denied?.ok).toBe(false);
    expect(denied?.error.issues[0].message).toBe("ConnectedAccountsCard.messagingRequiresPro");
    expect(denialCode(denied)).toBe("messagingRequiresPro");
    if (!denied) throw new Error("expected a denial");
    expect(serializeInteractorFailure(denied.error).issues[0].entitlement).toBe("messagingRequiresPro");
  });

  it("allows pro, business and enterprise", async () => {
    for (const plan of ["pro", "business", "enterprise"]) {
      const { service } = makeService({
        status: "active",
        trialEndDate: null,
        plan,
      });
      expect(await service.require("messaging")).toBeNull();
    }
  });

  it("allows an active trial on a messaging plan", async () => {
    const { service } = makeService({
      status: "trial",
      trialEndDate: ACTIVE_TRIAL,
      plan: "pro",
    });
    expect(await service.require("messaging")).toBeNull();
  });

  it("keeps the inbox and Mate of a cancelled subscription until its paid period ends", async () => {
    const paidUntilNextWeek = makeService({
      status: "cancelled",
      trialEndDate: null,
      plan: "pro",
      currentPeriodEnd: ACTIVE_TRIAL,
    });
    expect(await paidUntilNextWeek.service.require("messaging")).toBeNull();
    expect(await paidUntilNextWeek.service.require("agentChat")).toBeNull();

    const ended = makeService({
      status: "cancelled",
      trialEndDate: null,
      plan: "pro",
      currentPeriodEnd: EXPIRED_TRIAL,
    });
    expect(denialCode(await ended.service.require("messaging"))).toBe("paidSubscriptionRequired");
    expect(denialCode(await ended.service.require("agentChat"))).toBe("paidSubscriptionRequired");
  });

  it("denies an unusable subscription with paidSubscriptionRequired", async () => {
    const { service } = makeService({ status: "unPaid", trialEndDate: null, plan: "pro" });
    const denied = await service.require("messaging");
    expect(denialCode(denied)).toBe("paidSubscriptionRequired");
  });

  it("denies the inbox and Mate of a Free workspace with the plan that includes them", async () => {
    const { service } = makeService({ status: "trial", trialEndDate: EXPIRED_TRIAL, plan: "pro" });
    expect(denialCode(await service.require("messaging"))).toBe("messagingRequiresPro");
    expect(denialCode(await service.require("agentChat"))).toBe("agentChatRequiresPlan");
  });
});

describe("EntitlementService without a subscription row", () => {
  it("denies every feature with paidSubscriptionRequired instead of failing the lookup", async () => {
    const findSubscription = vi.fn().mockResolvedValue(null);
    const service = new EntitlementService({ findSubscription } as never);
    for (const feature of ["messaging", "sharedAccounts", "agentChat"] as const)
      expect(denialCode(await service.require(feature))).toBe("paidSubscriptionRequired");
  });

  it("explains a missing subscription for Mate with Mate's message instead of the channel message", async () => {
    const findSubscription = vi.fn().mockResolvedValue(null);
    const service = new EntitlementService({ findSubscription } as never);
    const mate = await service.require("agentChat");
    const channels = await service.require("messaging");
    expect(mate?.error.issues[0]?.message).toBe("ConnectedAccountsCard.agentChatRequiresSubscription");
    expect(channels?.error.issues[0]?.message).toBe("ConnectedAccountsCard.paidSubscriptionRequired");
  });
});

describe('EntitlementService.require("sharedAccounts")', () => {
  beforeEach(() => vi.clearAllMocks());

  it("denies pro with sharedAccountsRequiresBusiness", async () => {
    const { service } = makeService({
      status: "active",
      trialEndDate: null,
      plan: "pro",
    });
    const denied = await service.require("sharedAccounts");
    expect(denialCode(denied)).toBe("sharedAccountsRequiresBusiness");
  });

  it("allows business and enterprise", async () => {
    for (const plan of ["business", "enterprise"]) {
      const { service } = makeService({
        status: "active",
        trialEndDate: null,
        plan,
      });
      expect(await service.require("sharedAccounts")).toBeNull();
    }
  });
});

describe('EntitlementService.require("agentChat")', () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows every active cloud plan", async () => {
    for (const plan of ["starter", "pro", "business", "enterprise"]) {
      const { service } = makeService({
        status: "active",
        trialEndDate: null,
        plan,
      });
      expect(await service.require("agentChat")).toBeNull();
    }
  });
});

describe("EntitlementService self-hosted", () => {
  beforeEach(() => vi.clearAllMocks());

  it("denies with the cloud message before any subscription lookup", async () => {
    vi.resetModules();
    vi.doMock("@/env", () => ({
      env: { ...MOCK_ENV_MODULE.env, APP_MODE: "self-hosted" },
    }));
    vi.doMock("next-intl/server", () => ({
      getTranslations: () => Promise.resolve((key: string) => key),
      getLocale: () => Promise.resolve("en"),
    }));

    const { EntitlementService: SelfHosted } = await import("../entitlement.service");
    const findSubscription = vi.fn();
    const service = new SelfHosted({ findSubscription } as never);

    const messaging = await service.require("messaging");
    expect(denialCode(messaging)).toBe("messagingRequiresCloud");

    const shared = await service.require("sharedAccounts");
    expect(denialCode(shared)).toBe("sharedAccountsRequiresCloud");

    expect(findSubscription).not.toHaveBeenCalled();
  });
});

describe("EntitlementService demo", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows agent chat in demo mode through the ordinary plan gate", async () => {
    vi.resetModules();
    vi.doMock("@/env", () => ({
      env: { ...MOCK_ENV_MODULE.env, APP_MODE: "demo" },
    }));
    vi.doMock("next-intl/server", () => ({
      getTranslations: () => Promise.resolve((key: string) => key),
      getLocale: () => Promise.resolve("en"),
    }));

    const { EntitlementService: Demo } = await import("../entitlement.service");
    const findSubscription = vi.fn().mockResolvedValue({ plan: "pro", status: "active", trialEndDate: null });
    const service = new Demo({ findSubscription } as never);

    const denied = await service.require("agentChat");
    expect(denied).toBeNull();
    expect(findSubscription).toHaveBeenCalledOnce();

    findSubscription.mockResolvedValue({
      status: "active",
      trialEndDate: null,
      plan: "pro",
    });
    expect(await service.require("messaging")).toBeNull();
    expect(findSubscription).toHaveBeenCalledTimes(2);
  });
});

describe("EntitlementService Assistant kill switch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("denies only agent chat before subscription lookup", async () => {
    vi.resetModules();
    vi.doMock("@/env", () => ({
      env: {
        ...MOCK_ENV_MODULE.env,
        APP_MODE: "cloud",
        AGENT_CHAT_DISABLED: true,
      },
    }));
    vi.doMock("next-intl/server", () => ({
      getTranslations: () => Promise.resolve((key: string) => key),
      getLocale: () => Promise.resolve("en"),
    }));

    const { EntitlementService: Disabled } = await import("../entitlement.service");
    const findSubscription = vi.fn().mockResolvedValue({ status: "active", trialEndDate: null, plan: "pro" });
    const service = new Disabled({ findSubscription } as never);

    const denied = await service.require("agentChat");
    expect(denialCode(denied)).toBe("agentChatDisabled");
    expect(denied?.error.issues[0]?.message).toBe("ConnectedAccountsCard.agentChatDisabled");
    expect(findSubscription).not.toHaveBeenCalled();

    expect(await service.require("messaging")).toBeNull();
    expect(findSubscription).toHaveBeenCalledOnce();
  });
});
