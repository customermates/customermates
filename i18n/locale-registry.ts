type LocaleCapabilities = {
  offeredAsDisplayLanguage: boolean;
  offeredAsFormattingLocale: boolean;
  hasPublishedContent: boolean;
  marketingPaths: "all" | readonly string[];
  formattingTag: string;
  flagCode: string;
  countryCode: string;
  validationTag: string;
  textSearchConfig: TextSearchConfig;
  iso6393: string;
  defaultCurrency: string;
  assetLocale: string;
};

export type TextSearchConfig =
  | "english"
  | "german"
  | "french"
  | "italian"
  | "spanish"
  | "portuguese"
  | "dutch"
  | "simple";

export const LOCALE_REGISTRY = {
  en: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "en-US",
    flagCode: "us",
    countryCode: "US",
    validationTag: "en",
    textSearchConfig: "english",
    iso6393: "eng",
    defaultCurrency: "USD",
    assetLocale: "en",
  },
  de: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "de-DE",
    flagCode: "de",
    countryCode: "DE",
    validationTag: "de",
    textSearchConfig: "german",
    iso6393: "deu",
    defaultCurrency: "EUR",
    assetLocale: "de",
  },
  fr: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "fr-FR",
    flagCode: "fr",
    countryCode: "FR",
    validationTag: "fr",
    textSearchConfig: "french",
    iso6393: "fra",
    defaultCurrency: "EUR",
    assetLocale: "en",
  },
  it: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "it-IT",
    flagCode: "it",
    countryCode: "IT",
    validationTag: "it",
    textSearchConfig: "italian",
    iso6393: "ita",
    defaultCurrency: "EUR",
    assetLocale: "en",
  },
  es: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "es-ES",
    flagCode: "es",
    countryCode: "ES",
    validationTag: "es",
    textSearchConfig: "spanish",
    iso6393: "spa",
    defaultCurrency: "EUR",
    assetLocale: "es",
  },
  pt: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "pt-BR",
    flagCode: "br",
    countryCode: "BR",
    validationTag: "pt",
    textSearchConfig: "portuguese",
    iso6393: "por",
    defaultCurrency: "EUR",
    assetLocale: "pt",
  },
  pl: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "pl-PL",
    flagCode: "pl",
    countryCode: "PL",
    validationTag: "pl",
    textSearchConfig: "simple",
    iso6393: "pol",
    defaultCurrency: "EUR",
    assetLocale: "pl",
  },
  nl: {
    offeredAsDisplayLanguage: true,
    offeredAsFormattingLocale: true,
    hasPublishedContent: true,
    marketingPaths: "all",
    formattingTag: "nl-NL",
    flagCode: "nl",
    countryCode: "NL",
    validationTag: "nl",
    textSearchConfig: "dutch",
    iso6393: "nld",
    defaultCurrency: "EUR",
    assetLocale: "nl",
  },
} as const satisfies Record<string, LocaleCapabilities>;

export type LocaleCode = keyof typeof LOCALE_REGISTRY;

export type AppLocale = {
  [Code in LocaleCode]: (typeof LOCALE_REGISTRY)[Code]["offeredAsDisplayLanguage"] extends true ? Code : never;
}[LocaleCode];

export type ContentLocale = {
  [Code in LocaleCode]: (typeof LOCALE_REGISTRY)[Code]["hasPublishedContent"] extends true ? Code : never;
}[LocaleCode];

export type PartialMarketingLocale = {
  [Code in LocaleCode]: (typeof LOCALE_REGISTRY)[Code]["marketingPaths"] extends readonly [string, ...string[]]
    ? Code
    : never;
}[LocaleCode];

export type MarketingLocale = {
  [Code in LocaleCode]: Code extends ContentLocale ? Code : Code extends PartialMarketingLocale ? Code : never;
}[LocaleCode];

export type FormattingLocale = {
  [Code in LocaleCode]: (typeof LOCALE_REGISTRY)[Code]["offeredAsFormattingLocale"] extends true ? Code : never;
}[LocaleCode];

export type RoutingLocale = AppLocale | ContentLocale;

export type AssetLocale = (typeof LOCALE_REGISTRY)[LocaleCode]["assetLocale"];

export const DEFAULT_LOCALE: AppLocale & ContentLocale & FormattingLocale = "en";

export function isLocaleCode(value: unknown): value is LocaleCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(LOCALE_REGISTRY, value);
}

export function isAppLocale(value: unknown): value is AppLocale {
  return isLocaleCode(value) && LOCALE_REGISTRY[value].offeredAsDisplayLanguage;
}

export function isContentLocale(value: unknown): value is ContentLocale {
  return isLocaleCode(value) && LOCALE_REGISTRY[value].hasPublishedContent;
}

function marketingPathsOf(locale: LocaleCode): LocaleCapabilities["marketingPaths"] {
  return LOCALE_REGISTRY[locale].marketingPaths;
}

export function isPartialMarketingLocale(value: unknown): value is PartialMarketingLocale {
  if (!isLocaleCode(value) || isContentLocale(value)) return false;
  const paths = marketingPathsOf(value);
  return paths !== "all" && paths.length > 0;
}

export function isMarketingLocale(value: unknown): value is MarketingLocale {
  return isContentLocale(value) || isPartialMarketingLocale(value);
}

function normalizedRoutePath(routePath: string): string {
  const trimmed = routePath.replace(/\/+$/u, "");
  return trimmed === "" ? "/" : trimmed.toLowerCase();
}

export const CONTENT_LOCALES_BY_PATH: Readonly<Record<string, readonly ContentLocale[]>> = {
  "/blog/crm-for-independent-consultants": ["de", "en"],
  "/blog/crm-with-linkedin-and-email": ["de", "en"],
};

const CONTENT_LOCALES_BY_SECTION: Readonly<Record<string, readonly ContentLocale[]>> = {
  "/lp": ["de"],
};

function sectionOf(path: string): string {
  return path.split("/", 2).join("/");
}

export function isMarketingPathPublished(locale: unknown, routePath: string): locale is MarketingLocale {
  const path = normalizedRoutePath(routePath);
  if (isContentLocale(locale)) {
    const limitedTo = CONTENT_LOCALES_BY_PATH[path] ?? CONTENT_LOCALES_BY_SECTION[sectionOf(path)];
    return limitedTo?.includes(locale) ?? true;
  }
  if (!isPartialMarketingLocale(locale)) return false;
  const paths = marketingPathsOf(locale);
  return paths !== "all" && paths.includes(path);
}

export function isFormattingLocale(value: unknown): value is FormattingLocale {
  return isLocaleCode(value) && LOCALE_REGISTRY[value].offeredAsFormattingLocale;
}

export function isRoutingLocale(value: unknown): value is RoutingLocale {
  return isAppLocale(value) || isContentLocale(value);
}

export const REGISTERED_LOCALES: readonly LocaleCode[] = Object.keys(LOCALE_REGISTRY) as LocaleCode[];

export const APP_LOCALES: readonly AppLocale[] = REGISTERED_LOCALES.filter(isAppLocale);

export const CONTENT_LOCALES: readonly ContentLocale[] = REGISTERED_LOCALES.filter(isContentLocale);

export const PARTIAL_MARKETING_LOCALES: readonly PartialMarketingLocale[] =
  REGISTERED_LOCALES.filter(isPartialMarketingLocale);

export const MARKETING_LOCALES: readonly MarketingLocale[] = REGISTERED_LOCALES.filter(isMarketingLocale);

export function marketingLocalesForPath(routePath: string): readonly MarketingLocale[] {
  return MARKETING_LOCALES.filter((locale) => isMarketingPathPublished(locale, routePath));
}

export function partialMarketingPaths(locale: PartialMarketingLocale): readonly string[] {
  const paths = marketingPathsOf(locale);
  return paths === "all" ? [] : paths;
}

export const FORMATTING_LOCALES: readonly FormattingLocale[] = REGISTERED_LOCALES.filter(isFormattingLocale);

export const ROUTING_LOCALES: readonly RoutingLocale[] = REGISTERED_LOCALES.filter(isRoutingLocale);

export const ASSET_LOCALES: readonly AssetLocale[] = [
  ...new Set(REGISTERED_LOCALES.map(assetLocaleFor)),
] satisfies readonly LocaleCode[];

export function localeDefaultCurrency(value: unknown): string {
  return LOCALE_REGISTRY[isLocaleCode(value) ? value : DEFAULT_LOCALE].defaultCurrency;
}

export function appLocaleOrDefault(value: unknown): AppLocale {
  return isAppLocale(value) ? value : DEFAULT_LOCALE;
}

export function marketingLocaleOrDefault(value: unknown): MarketingLocale {
  return isMarketingLocale(value) ? value : DEFAULT_LOCALE;
}

export function contentLocaleOrDefault(value: unknown): ContentLocale {
  return isContentLocale(value) ? value : DEFAULT_LOCALE;
}

export function formattingTagFor(locale: LocaleCode): string {
  return LOCALE_REGISTRY[locale].formattingTag;
}

export function validationTagFor(locale: AppLocale): string {
  return LOCALE_REGISTRY[locale].validationTag;
}

export function assetLocaleFor(locale: LocaleCode): AssetLocale {
  return LOCALE_REGISTRY[locale].assetLocale;
}

export function flagCodeFor(locale: LocaleCode): string {
  return LOCALE_REGISTRY[locale].flagCode;
}

export function countryCodeFor(locale: unknown): string {
  return LOCALE_REGISTRY[isLocaleCode(locale) ? locale : DEFAULT_LOCALE].countryCode;
}

export function textSearchConfigFor(locale: unknown): TextSearchConfig {
  return isLocaleCode(locale)
    ? LOCALE_REGISTRY[locale].textSearchConfig
    : LOCALE_REGISTRY[DEFAULT_LOCALE].textSearchConfig;
}

export function ownLanguageNameFor(language: string): string {
  const name = new Intl.DisplayNames([language], { type: "language" }).of(language) ?? language;
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
}

function localeFromLanguageTag<Locale extends LocaleCode>(value: string, locales: readonly Locale[]): Locale | null {
  let canonical: string;

  try {
    canonical = Intl.getCanonicalLocales(value)[0] ?? "";
  } catch {
    return null;
  }

  const exact = locales.find((locale) => locale.toLowerCase() === canonical.toLowerCase());
  if (exact) return exact;

  const base = canonical.split("-")[0]?.toLowerCase();
  return locales.find((locale) => locale.toLowerCase() === base) ?? null;
}

export function appLocaleFromLanguageTag(value: string): AppLocale | null {
  return localeFromLanguageTag(value, APP_LOCALES);
}

export function routingLocaleFromUrlSegment(value: string): RoutingLocale | null {
  return ROUTING_LOCALES.find((locale) => locale.toLowerCase() === value.toLowerCase()) ?? null;
}

export function routingLocaleFromPathname(pathname: string): RoutingLocale | null {
  const firstSegment = pathname.split("/")[1];
  return firstSegment ? routingLocaleFromUrlSegment(firstSegment) : null;
}

export function stripLocalePrefix(pathname: string): string {
  const locale = routingLocaleFromPathname(pathname);
  if (locale === null) return pathname;
  const remainder = pathname.slice(locale.length + 1);
  return remainder === "" ? "/" : remainder;
}

export function buildLocalePath(locale: string, routePath: string): string {
  return routePath === "/" ? `/${locale}` : `/${locale}${routePath}`;
}
