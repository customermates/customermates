import type { MessagingProvider, RecordIdentityProvider } from "@/generated/prisma";

import { isEmailProvider } from "@/features/records/record-identity-provider";

const FILEABLE_EMAIL_PROVIDERS: ReadonlyArray<MessagingProvider> = ["mail", "outlook"];

export function isFileableEmailProvider(provider: MessagingProvider): boolean {
  return FILEABLE_EMAIL_PROVIDERS.includes(provider);
}

export function messagingProviderFor(provider: RecordIdentityProvider): MessagingProvider {
  return provider === "phone" ? "whatsapp" : provider;
}

const SOCIAL_PROVIDERS: ReadonlyArray<MessagingProvider> = ["linkedin", "instagram"];

export function isSocialProvider(provider: MessagingProvider): boolean {
  return SOCIAL_PROVIDERS.includes(provider);
}

export const LINKEDIN_PRODUCTS = ["classic", "sales_navigator", "recruiter"] as const;
export type LinkedinProduct = (typeof LINKEDIN_PRODUCTS)[number];

export const LINKEDIN_PRODUCT_PRIMARY_INBOX: Record<LinkedinProduct, string> = {
  classic: "CLASSIC_PRIMARY",
  sales_navigator: "SALES_NAVIGATOR_PRIMARY",
  recruiter: "RECRUITER_PRIMARY",
};

export function deriveLinkedinProducts(inboxIds: string[]): LinkedinProduct[] {
  return LINKEDIN_PRODUCTS.filter((product) => inboxIds.includes(LINKEDIN_PRODUCT_PRIMARY_INBOX[product]));
}

const FACEBOOK_PAGE_INBOX = /^PAGE_(\d+)_INBOX$/;

export function facebookPageInboxIds(inboxIds: string[]): string[] {
  return inboxIds.filter((id) => FACEBOOK_PAGE_INBOX.test(id)).sort();
}

export function isUsableSenderFor(
  account: { status: string; provider: MessagingProvider; hasMessaging?: boolean },
  provider: MessagingProvider,
): boolean {
  if (account.status !== "ok") return false;
  if (account.hasMessaging === false) return false;
  return isEmailProvider(provider) ? isEmailProvider(account.provider) : account.provider === provider;
}

const ACCOUNT_ACTION_STATUSES: ReadonlyArray<string> = ["credentials", "permissions", "error"];

export function accountNeedsAction(account: { status: string }): boolean {
  return ACCOUNT_ACTION_STATUSES.includes(account.status);
}

export function getProviderProfileUrl(provider: RecordIdentityProvider, value: string): string | null {
  if (!value) return null;
  if (value.startsWith("http://") || value.startsWith("https://")) return value;

  const handle = value.replace(/^@/, "");

  switch (provider) {
    case "linkedin":
      return `https://www.linkedin.com/in/${handle}`;
    case "telegram":
      return `https://t.me/${handle}`;
    case "instagram":
      return `https://www.instagram.com/${handle}`;
    case "facebook":
      return /^\d+$/.test(handle)
        ? `https://www.facebook.com/profile.php?id=${handle}`
        : `https://www.facebook.com/${handle}`;
    default:
      return null;
  }
}

export const DRAFT_THREAD_PREFIX = "draft_";

export function isDraftThreadId(unipileThreadId: string): boolean {
  return unipileThreadId.startsWith(DRAFT_THREAD_PREFIX);
}
