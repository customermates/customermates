import {
  MARKETING_LOCALES,
  isMarketingLocale,
  marketingLocaleOrDefault,
  type MarketingLocale,
} from "@/i18n/locale-registry";

import {
  CLOUD_TRIAL,
  CLOUD_WORKSPACE_CREATION_LIMIT,
  formatCommercialAmount,
  getCommercialOfferOrThrow,
  getPlanDefinition,
  GIB,
  isPlanId,
  MIB,
  totalPriceAmountMinor,
  type PlanEntitlements,
  type PlanUsageLimits,
} from "./plan-catalog";

const TOKEN_PATTERN = /\[\[commercial\.([^\]]+)\]\]/g;
const MARKETING_LOCALE_PATTERN = new RegExp(`(?:^|[/\\\\])(${MARKETING_LOCALES.join("|")})(?:[/\\\\])`);

type AllowanceLabels = { unlimited: string; contract: string };

const COMMERCIAL_ALLOWANCE_LABELS: Record<MarketingLocale, AllowanceLabels> = {
  de: { unlimited: "unbegrenzt", contract: "individuell" },
  en: { unlimited: "unlimited", contract: "custom" },
  fr: { unlimited: "illimité", contract: "sur mesure" },
  it: { unlimited: "illimitato", contract: "personalizzato" },
  es: { unlimited: "ilimitado", contract: "personalizado" },
  pt: { unlimited: "ilimitado", contract: "personalizado" },
  pl: { unlimited: "bez limitu", contract: "indywidualny" },
  nl: { unlimited: "onbeperkt", contract: "op maat" },
};

function allowanceLabels(locale: string): AllowanceLabels {
  return COMMERCIAL_ALLOWANCE_LABELS[marketingLocaleOrDefault(locale.split("-")[0])];
}

export function contentLocaleFromPath(filePath: string): MarketingLocale {
  const locale = filePath.match(MARKETING_LOCALE_PATTERN)?.[1];
  if (isMarketingLocale(locale)) return locale;
  throw new Error(`Cannot resolve commercial-token locale from ${filePath}`);
}

function resolvePriceToken(parts: string[], locale: string): string {
  const [, rawPlan, rawCadence, modifier, rawSeats, periodModifier, rawPeriods] = parts;
  if (!rawPlan || !isPlanId(rawPlan) || (rawCadence !== "monthly" && rawCadence !== "annual"))
    throw new Error(`Invalid commercial price token: ${parts.join(".")}`);

  const offer = getCommercialOfferOrThrow(rawPlan, rawCadence);
  if (modifier === undefined) {
    if (parts.length !== 3) throw new Error(`Invalid commercial price token: ${parts.join(".")}`);
    return formatCommercialAmount(offer.unitPriceMinor, locale, offer.currency);
  }
  if (modifier !== "seats" || !rawSeats || !/^\d+$/.test(rawSeats))
    throw new Error(`Invalid commercial price token: ${parts.join(".")}`);

  let amountMinor = totalPriceAmountMinor(offer, Number(rawSeats));
  if (periodModifier === undefined) {
    if (parts.length !== 5) throw new Error(`Invalid commercial price token: ${parts.join(".")}`);
  } else {
    if (
      parts.length !== 7 ||
      periodModifier !== "months" ||
      !rawPeriods ||
      !/^\d+$/.test(rawPeriods) ||
      !Number.isSafeInteger(Number(rawPeriods)) ||
      Number(rawPeriods) < 1
    )
      throw new Error(`Invalid commercial price token: ${parts.join(".")}`);
    amountMinor *= Number(rawPeriods);
    if (!Number.isSafeInteger(amountMinor))
      throw new Error(`Commercial price token total exceeds the safe integer range: ${parts.join(".")}`);
  }

  return formatCommercialAmount(amountMinor, locale, offer.currency);
}

const COUNTED_ENTITLEMENTS = [
  "includedAccountsPerUser",
  "includedRoutinesPerUser",
  "activeAutomationRules",
  "formSubmissionsPerMonth",
] as const satisfies readonly (keyof PlanEntitlements)[];

type CountedEntitlement = (typeof COUNTED_ENTITLEMENTS)[number];

function isCountedEntitlement(value: string): value is CountedEntitlement {
  return (COUNTED_ENTITLEMENTS as readonly string[]).includes(value);
}

function resolveEntitlementToken(parts: string[], locale: string): string {
  const [, rawPlan, entitlement] = parts;
  if (parts.length !== 3 || !rawPlan || !isPlanId(rawPlan) || !entitlement || !isCountedEntitlement(entitlement))
    throw new Error(`Invalid commercial entitlement token: ${parts.join(".")}`);

  const value = getPlanDefinition(rawPlan).entitlements[entitlement];
  return value === "unlimited" ? allowanceLabels(locale).unlimited : new Intl.NumberFormat(locale).format(value);
}

function resolveStorageToken(parts: string[], locale: string): string {
  const [, rawPlan] = parts;
  if (parts.length !== 2 || !rawPlan || !isPlanId(rawPlan))
    throw new Error(`Invalid commercial storage token: ${parts.join(".")}`);
  const bytes = getPlanDefinition(rawPlan).entitlements.fileStorageBytesPerActiveUser;
  if (bytes === "contract") return allowanceLabels(locale).contract;
  if (bytes === null) return allowanceLabels(locale).unlimited;
  return `${new Intl.NumberFormat(locale).format(bytes / GIB)} GB`;
}

const USAGE_LIMITS = [
  "maxMembers",
  "maxRecords",
  "fileStorageBytes",
  "apiRequestsPerMinute",
  "apiRequestsPerDay",
] as const satisfies readonly (keyof PlanUsageLimits)[];

function isUsageLimit(value: string): value is (typeof USAGE_LIMITS)[number] {
  return (USAGE_LIMITS as readonly string[]).includes(value);
}

function resolveLimitToken(parts: string[], locale: string): string {
  const [, rawPlan, limit] = parts;
  if (parts.length !== 3 || !rawPlan || !isPlanId(rawPlan) || !limit || !isUsageLimit(limit))
    throw new Error(`Invalid commercial limit token: ${parts.join(".")}`);
  const limits = getPlanDefinition(rawPlan).entitlements.usageLimits;
  if (!limits) throw new Error(`Plan has no usage limits: ${parts.join(".")}`);
  const value = limits[limit];
  if (limit === "fileStorageBytes") return `${new Intl.NumberFormat(locale).format(value / MIB)} MB`;
  return new Intl.NumberFormat(locale).format(value);
}

function resolveCommercialToken(token: string, locale: string): string {
  const parts = token.split(".");
  if (parts[0] === "limit") return resolveLimitToken(parts, locale);
  if (parts[0] === "storage") return resolveStorageToken(parts, locale);
  if (parts[0] === "price") return resolvePriceToken(parts, locale);
  if (token === "trial.days") return String(CLOUD_TRIAL.days);
  if (token === "workspaces.creationLimit") return String(CLOUD_WORKSPACE_CREATION_LIMIT);
  if (parts[0] === "entitlement") return resolveEntitlementToken(parts, locale);
  throw new Error(`Unknown commercial token: ${token}`);
}

export function resolveCommercialTokens(value: string, locale: string): string {
  const resolved = value.replace(TOKEN_PATTERN, (_match, token: string) => resolveCommercialToken(token, locale));
  if (resolved.includes("[[commercial.")) throw new Error("Malformed or unresolved commercial token");
  return resolved;
}

export function resolveCommercialTokensDeep<T>(value: T, locale: string): T {
  if (typeof value === "string") return resolveCommercialTokens(value, locale) as T;
  if (Array.isArray(value)) return value.map((item) => resolveCommercialTokensDeep(item, locale)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolveCommercialTokensDeep(item, locale)]),
    ) as T;
  }
  return value;
}

export function unresolvedCommercialTokens(value: string): string[] {
  return [...value.matchAll(TOKEN_PATTERN)].map((match) => match[0]);
}
