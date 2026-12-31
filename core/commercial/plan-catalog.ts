export const PLAN_IDS = ["free", "starter", "pro", "business", "max", "enterprise"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const PURCHASABLE_PLAN_IDS = ["starter", "pro", "business", "max"] as const;
export type PurchasablePlanId = (typeof PURCHASABLE_PLAN_IDS)[number];

export const BILLING_CADENCES = ["monthly", "annual"] as const;
type BillingCadence = (typeof BILLING_CADENCES)[number];

export const AVAILABLE_BILLING_CADENCES = ["monthly"] as const satisfies readonly BillingCadence[];
export type AvailableBillingCadence = (typeof AVAILABLE_BILLING_CADENCES)[number];

export type OfferId = `${PurchasablePlanId}:${AvailableBillingCadence}`;

export type PlanEntitlements = {
  agentChat: boolean;
  agentChatAdvanced: boolean;
  agentOwnKey: boolean;
  messaging: boolean;
  includedAccountsPerUser: number | "unlimited";
  includedRoutinesPerUser: number | "unlimited";
  sharedAccounts: boolean;
  hostedAiUsageMultiplier: number | "contract" | null;
  hostedAiCreditsPerActiveUser: number | "contract" | null;
  fileStorageBytesPerActiveUser: number | "contract" | null;
  webhooks: boolean;
  formSubmissionsPerMonth: number | "unlimited";
  formBadge: boolean;
  activeAutomationRules: number | "unlimited";
  usageLimits: PlanUsageLimits | null;
};

export type PlanUsageLimits = {
  maxMembers: number;
  maxRecords: number;
  fileStorageBytes: number;
  apiRequestsPerMinute: number;
  apiRequestsPerDay: number;
};

const MIB = 1024 ** 2;
export const GIB = 1024 ** 3;
export const ENTERPRISE_DEFAULT_FILE_STORAGE_BYTES_PER_USER = 50 * GIB;
export const HOSTED_AI_BASE_CREDITS_PER_ACTIVE_USER = 100;

function hostedAiUsage<const Multiplier extends number>(multiplier: Multiplier) {
  return {
    hostedAiUsageMultiplier: multiplier,
    hostedAiCreditsPerActiveUser: HOSTED_AI_BASE_CREDITS_PER_ACTIVE_USER * multiplier,
  };
}

export type CommercialOffer = {
  id: OfferId;
  plan: PurchasablePlanId;
  cadence: AvailableBillingCadence;
  currency: "EUR";
  unitPriceMinor: number;
  intervalUnit: "month";
  intervalQuantity: 1;
  billingModel: "per-seat";
};

type SelfServePlanDefinition = {
  plan: PurchasablePlanId;
  availability: "self-serve";
  entitlements: PlanEntitlements;
  offers: Record<AvailableBillingCadence, CommercialOffer>;
};

type SalesLedPlanDefinition = {
  plan: "enterprise";
  availability: "sales-led";
  entitlements: PlanEntitlements;
  offers: Record<string, never>;
};

type FreePlanDefinition = {
  plan: "free";
  availability: "free";
  entitlements: PlanEntitlements;
  offers: Record<string, never>;
};

type PlanDefinition = FreePlanDefinition | SelfServePlanDefinition | SalesLedPlanDefinition;

export const CLOUD_TRIAL = {
  plan: "pro",
  days: 14,
  owner: "application",
  providerTrialDays: 0,
} as const satisfies {
  plan: PurchasablePlanId;
  days: number;
  owner: "application";
  providerTrialDays: number;
};

export const CLOUD_WORKSPACE_CREATION_LIMIT = 20;

export const CLOUD_DAILY_WORKSPACE_CREATION_LIMIT = 3;

export const FREE_PLAN_ID = "free" satisfies PlanId;

export const FREE_PLAN_UPGRADE_PLAN = "starter" satisfies PurchasablePlanId;

export const PLAN_CATALOG = {
  free: {
    plan: "free",
    availability: "free",
    entitlements: {
      agentChat: false,
      agentChatAdvanced: false,
      agentOwnKey: false,
      messaging: false,
      includedAccountsPerUser: 0,
      includedRoutinesPerUser: 0,
      sharedAccounts: false,
      hostedAiUsageMultiplier: null,
      hostedAiCreditsPerActiveUser: null,
      fileStorageBytesPerActiveUser: null,
      webhooks: false,
      formSubmissionsPerMonth: 50,
      formBadge: true,
      activeAutomationRules: 3,
      usageLimits: {
        maxMembers: 1,
        maxRecords: 250,
        fileStorageBytes: 100 * MIB,
        apiRequestsPerMinute: 30,
        apiRequestsPerDay: 200,
      },
    },
    offers: {},
  },
  starter: {
    plan: "starter",
    availability: "self-serve",
    entitlements: {
      agentChat: true,
      agentChatAdvanced: false,
      agentOwnKey: true,
      messaging: false,
      includedAccountsPerUser: 0,
      includedRoutinesPerUser: 1,
      sharedAccounts: false,
      ...hostedAiUsage(1),
      fileStorageBytesPerActiveUser: Number(GIB),
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: 20,
      usageLimits: null,
    },
    offers: {
      monthly: {
        id: "starter:monthly",
        plan: "starter",
        cadence: "monthly",
        currency: "EUR",
        unitPriceMinor: 1_200,
        intervalUnit: "month",
        intervalQuantity: 1,
        billingModel: "per-seat",
      },
    },
  },
  pro: {
    plan: "pro",
    availability: "self-serve",
    entitlements: {
      agentChat: true,
      agentChatAdvanced: true,
      agentOwnKey: true,
      messaging: true,
      includedAccountsPerUser: 1,
      includedRoutinesPerUser: 5,
      sharedAccounts: false,
      ...hostedAiUsage(3),
      fileStorageBytesPerActiveUser: 5 * GIB,
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: "unlimited",
      usageLimits: null,
    },
    offers: {
      monthly: {
        id: "pro:monthly",
        plan: "pro",
        cadence: "monthly",
        currency: "EUR",
        unitPriceMinor: 2_900,
        intervalUnit: "month",
        intervalQuantity: 1,
        billingModel: "per-seat",
      },
    },
  },
  business: {
    plan: "business",
    availability: "self-serve",
    entitlements: {
      agentChat: true,
      agentChatAdvanced: true,
      agentOwnKey: true,
      messaging: true,
      includedAccountsPerUser: 3,
      includedRoutinesPerUser: "unlimited",
      sharedAccounts: true,
      ...hostedAiUsage(10),
      fileStorageBytesPerActiveUser: 20 * GIB,
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: "unlimited",
      usageLimits: null,
    },
    offers: {
      monthly: {
        id: "business:monthly",
        plan: "business",
        cadence: "monthly",
        currency: "EUR",
        unitPriceMinor: 6_900,
        intervalUnit: "month",
        intervalQuantity: 1,
        billingModel: "per-seat",
      },
    },
  },
  max: {
    plan: "max",
    availability: "self-serve",
    entitlements: {
      agentChat: true,
      agentChatAdvanced: true,
      agentOwnKey: true,
      messaging: true,
      includedAccountsPerUser: 10,
      includedRoutinesPerUser: "unlimited",
      sharedAccounts: true,
      ...hostedAiUsage(20),
      fileStorageBytesPerActiveUser: 50 * GIB,
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: "unlimited",
      usageLimits: null,
    },
    offers: {
      monthly: {
        id: "max:monthly",
        plan: "max",
        cadence: "monthly",
        currency: "EUR",
        unitPriceMinor: 14_900,
        intervalUnit: "month",
        intervalQuantity: 1,
        billingModel: "per-seat",
      },
    },
  },
  enterprise: {
    plan: "enterprise",
    availability: "sales-led",
    entitlements: {
      agentChat: true,
      agentChatAdvanced: true,
      agentOwnKey: true,
      messaging: true,
      includedAccountsPerUser: "unlimited",
      includedRoutinesPerUser: "unlimited",
      sharedAccounts: true,
      hostedAiUsageMultiplier: "contract",
      hostedAiCreditsPerActiveUser: "contract",
      fileStorageBytesPerActiveUser: "contract",
      webhooks: true,
      formSubmissionsPerMonth: "unlimited",
      formBadge: false,
      activeAutomationRules: "unlimited",
      usageLimits: null,
    },
    offers: {},
  },
} as const satisfies Record<PlanId, PlanDefinition>;

export const FREE_PLAN_USAGE_LIMITS: PlanUsageLimits = PLAN_CATALOG.free.entitlements.usageLimits;

export const TEAM_PLAN_ID = "business" satisfies PurchasablePlanId;

export const CLOUD_TRIAL_HOSTED_AI_USAGE_MULTIPLIER =
  PLAN_CATALOG[CLOUD_TRIAL.plan].entitlements.hostedAiUsageMultiplier;

export const CLOUD_TRIAL_HOSTED_AI_CREDITS_PER_ACTIVE_USER =
  HOSTED_AI_BASE_CREDITS_PER_ACTIVE_USER * CLOUD_TRIAL_HOSTED_AI_USAGE_MULTIPLIER;

export const COMMERCIAL_OFFERS = PURCHASABLE_PLAN_IDS.map((plan) => PLAN_CATALOG[plan].offers.monthly);

export function isPlanId(value: string): value is PlanId {
  return (PLAN_IDS as readonly string[]).includes(value);
}

export function isPurchasablePlanId(value: string): value is PurchasablePlanId {
  return (PURCHASABLE_PLAN_IDS as readonly string[]).includes(value);
}

export function getPlanDefinition(plan: PlanId): PlanDefinition {
  return PLAN_CATALOG[plan];
}

export function getCommercialOffer(plan: PlanId, cadence: BillingCadence): CommercialOffer | null {
  if (!isPurchasablePlanId(plan) || cadence !== "monthly") return null;
  return PLAN_CATALOG[plan].offers.monthly;
}

export function getCommercialOfferOrThrow(plan: PlanId, cadence: BillingCadence): CommercialOffer {
  const offer = getCommercialOffer(plan, cadence);
  if (!offer) throw new Error(`Commercial offer is unavailable for ${plan}:${cadence}`);
  return offer;
}

export function totalPriceAmountMinor(offer: CommercialOffer, seats: number): number {
  if (!Number.isSafeInteger(seats) || seats < 1) throw new Error("Seat count must be a positive integer");
  const total = offer.unitPriceMinor * seats;
  if (!Number.isSafeInteger(total)) throw new Error("Price total exceeds the safe integer range");
  return total;
}

export function formatCommercialAmount(
  amountMinor: number,
  locale: string,
  currency: CommercialOffer["currency"] = "EUR",
): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0)
    throw new Error("Amount must be non-negative integer cents");
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}
