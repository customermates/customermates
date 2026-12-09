export const BILLING_PORTAL_PURPOSES = ["manage", "changePlan"] as const;
export type BillingPortalPurpose = (typeof BILLING_PORTAL_PURPOSES)[number];
