import type { MessagingProvider, RecordIdentityProvider } from "@/generated/prisma";

const EMAIL_PROVIDERS: ReadonlyArray<RecordIdentityProvider> = ["mail", "google", "outlook"];

export function isEmailProvider(provider: RecordIdentityProvider): boolean {
  return EMAIL_PROVIDERS.includes(provider);
}

const PHONE_PROVIDERS: ReadonlyArray<RecordIdentityProvider> = ["phone", "whatsapp"];

export function isPhoneProvider(provider: RecordIdentityProvider): boolean {
  return PHONE_PROVIDERS.includes(provider);
}

export function channelClass(provider: RecordIdentityProvider): string {
  if (isEmailProvider(provider)) return "email";
  if (isPhoneProvider(provider)) return "phone";
  return provider;
}

export function channelLabelKey(provider: RecordIdentityProvider): RecordIdentityProvider {
  return isEmailProvider(provider) ? "mail" : provider;
}

export const CHANNEL_GROUPS = ["email", "phone", "social"] as const;
export type ChannelGroup = (typeof CHANNEL_GROUPS)[number];

export function channelGroup(provider: RecordIdentityProvider, value: string): ChannelGroup {
  if (isEmailProvider(provider)) return "email";
  return isPhoneProvider(provider) && /^\+[1-9]\d{6,14}$/.test(value) ? "phone" : "social";
}

export function byChannelGroup<T extends { provider: RecordIdentityProvider; value: string }>(identities: T[]): T[] {
  return CHANNEL_GROUPS.flatMap((group) =>
    identities.filter((identity) => channelGroup(identity.provider, identity.value) === group),
  );
}

const DETERMINISTIC_PROVIDERS: ReadonlyArray<RecordIdentityProvider> = [
  "mail",
  "google",
  "outlook",
  "whatsapp",
  "phone",
];

export function isDeterministicProvider(provider: RecordIdentityProvider): boolean {
  return DETERMINISTIC_PROVIDERS.includes(provider);
}

export const HANDLE_PROVIDERS: ReadonlyArray<MessagingProvider> = ["linkedin", "telegram", "instagram", "facebook"];

export function isHandleProvider(provider: RecordIdentityProvider): boolean {
  return (HANDLE_PROVIDERS as ReadonlyArray<RecordIdentityProvider>).includes(provider);
}
