import type { Environment } from "./request-origin";

import { BRAND_DOMAIN, CLOUD_ORIGIN } from "./brand";
import { addDomain, isVercelDeployment, normalizeBaseUrl, normalizeVercelHostname } from "./request-origin";

export type AppMode = "cloud" | "demo" | "self-hosted";

const LOCAL_BASE_URL = "http://localhost:4000";

function isDefaultVercelEnvironment(target: string | undefined): boolean {
  return !target || target === "production" || target === "preview" || target === "development";
}

export const BILLING_PROVIDERS = ["lemonsqueezy", "stripe"] as const;
export type BillingProvider = (typeof BILLING_PROVIDERS)[number];

export function resolveBillingProvider(value: string | undefined): BillingProvider {
  const normalized = value?.trim();
  if (!normalized) return "lemonsqueezy";
  if ((BILLING_PROVIDERS as readonly string[]).includes(normalized)) return normalized as BillingProvider;

  throw new Error(`BILLING_PROVIDER must be configured as ${BILLING_PROVIDERS.map((p) => `"${p}"`).join(" or ")}`);
}

const SWITCH_ON = new Set(["true", "1", "yes", "on"]);
const SWITCH_OFF = new Set(["false", "0", "no", "off"]);

export function resolveSwitch(name: string, value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return false;
  if (SWITCH_ON.has(normalized)) return true;
  if (SWITCH_OFF.has(normalized)) return false;

  throw new Error(`${name} must be configured as "true" or "false"`);
}

export function resolveOptionalBigInt(name: string, value: string | undefined): bigint | null {
  const normalized = value?.trim();
  if (!normalized) return null;
  if (!/^\d+$/u.test(normalized)) throw new Error(`${name} must be configured as a whole number of microcents`);

  return BigInt(normalized);
}

export type FileStorageDriverName = "database" | "s3" | "vercel-blob";

export function resolveFileStorageDriver(value: string | undefined): FileStorageDriverName {
  const normalized = value?.trim();
  if (!normalized) return "database";
  if (normalized !== "database" && normalized !== "s3" && normalized !== "vercel-blob")
    throw new Error("FILE_STORAGE_DRIVER must be database, s3, or vercel-blob");
  return normalized;
}

export function resolvePositiveInteger(name: string, value: string | undefined, fallback: number): number {
  const normalized = value?.trim();
  if (!normalized) return fallback;
  if (!/^[1-9]\d*$/u.test(normalized) || !Number.isSafeInteger(Number(normalized)))
    throw new Error(`${name} must be configured as a positive whole number`);
  return Number(normalized);
}

export function resolveTrustedProxyHops(value: string | undefined): number {
  const normalized = value?.trim();
  if (!normalized) return 1;
  if (!/^(0|[1-9]\d?)$/u.test(normalized))
    throw new Error("TRUSTED_PROXY_HOPS must be configured as a whole number from 0 to 99");
  return Number(normalized);
}

export function resolveFileMaxUploadBytes(value: string | undefined): number {
  return resolvePositiveInteger("FILE_MAX_UPLOAD_BYTES", value, 1024 * 1024 * 1024);
}

export function resolveOptionalHttpUrl(name: string, value: string | undefined): string | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${name} must use http or https`);
  return normalized.replace(/\/+$/u, "");
}

const DEFAULT_POSTAL_CODE_DATA_URL = "https://download.geonames.org/export/zip";

export function resolvePostalCodeDataUrl(value: string | undefined): string | null {
  const normalized = value?.trim();
  if (!normalized) return DEFAULT_POSTAL_CODE_DATA_URL;
  if (normalized.toLowerCase() === "off") return null;
  return resolveOptionalHttpUrl("POSTAL_CODE_DATA_URL", normalized) ?? null;
}

const TEMPLATE_RESEND_API_KEY = "xxx";

export function resolveResendApiKey(source: Environment): string | undefined {
  const key = source.RESEND_API_KEY?.trim();
  return key && key.toLowerCase() !== TEMPLATE_RESEND_API_KEY ? key : undefined;
}

export function resolveOperatorEmail(source: Environment): string {
  return source.RESEND_OPERATOR_EMAIL?.trim() || source.RESEND_FROM_EMAIL?.trim() || "";
}

export function resolveAppMode(source: Environment): AppMode {
  const appMode = source.APP_MODE?.trim();
  if (!appMode) throw new Error("APP_MODE must be configured as self-hosted, cloud, or demo");
  if (appMode !== "self-hosted" && appMode !== "cloud" && appMode !== "demo")
    throw new Error("APP_MODE must be self-hosted, cloud, or demo");
  return appMode;
}

export function frameAncestorsPolicy(appMode: AppMode): string {
  return appMode === "demo"
    ? `frame-ancestors 'self' ${CLOUD_ORIGIN} https://*.${BRAND_DOMAIN}`
    : "frame-ancestors 'self'";
}

export function resolveVercelBranchOrigin(source: Environment): string | undefined {
  if (!isVercelDeployment(source) || source.VERCEL_ENV !== "preview") return undefined;
  const hostname = normalizeVercelHostname(source.VERCEL_BRANCH_URL, "VERCEL_BRANCH_URL");
  return hostname ? `https://${hostname}` : undefined;
}

export function resolveBaseUrl(source: Environment): string {
  const configuredBaseUrl = source.BASE_URL?.trim();
  if (configuredBaseUrl) return normalizeBaseUrl(configuredBaseUrl);

  if (isVercelDeployment(source)) {
    const target = source.VERCEL_TARGET_ENV?.trim();
    if (!isDefaultVercelEnvironment(target))
      throw new Error(`BASE_URL must be configured for the custom Vercel environment ${target}`);

    const branchOrigin = resolveVercelBranchOrigin(source);
    if (branchOrigin) return branchOrigin;

    if (source.VERCEL_ENV === "preview")
      throw new Error("VERCEL_BRANCH_URL must be configured when BASE_URL is omitted in Preview");

    throw new Error("BASE_URL must be configured for this Vercel environment");
  }

  if (source.NODE_ENV === "production" && source.APP_MODE !== "self-hosted")
    throw new Error("BASE_URL must be configured in production");
  return LOCAL_BASE_URL;
}

export function resolveAuthAllowedHosts(source: Environment, baseUrl: string): string[] {
  const hosts = new Set<string>([new URL(baseUrl).host]);

  addDomain(hosts, source.OAUTH_PROXY_URL);

  if (isVercelDeployment(source)) {
    addDomain(hosts, source.VERCEL_PROJECT_PRODUCTION_URL);
    const branchHostname = normalizeVercelHostname(source.VERCEL_BRANCH_URL, "VERCEL_BRANCH_URL");
    const deploymentHostname = normalizeVercelHostname(source.VERCEL_URL, "VERCEL_URL");

    if (branchHostname) hosts.add(branchHostname);
    if (deploymentHostname) hosts.add(deploymentHostname);
  }

  return [...hosts];
}
