import { SIGNUP_FROM_QUERY_PARAM, SIGNUP_PATH } from "@/core/acquisition/signup-link";
import { PUBLIC_DEMO_ORIGIN } from "@/core/marketing/public-demo-origin";

import { CAMPAIGN_QUERY_PARAMS, isCampaignValue } from "./campaign-query-params";

const PUBLIC_DEMO_HOST = new URL(PUBLIC_DEMO_ORIGIN).host;
const CAMPAIGN_KEYS = Object.values(CAMPAIGN_QUERY_PARAMS);
const LOCALIZED_SIGNUP_PATH = /^\/[a-z]{2}(?:-[a-z]{2})?\/auth\/signup$/iu;

export function campaignParams(search: string): [string, string][] {
  const params = new URLSearchParams(search);
  const pairs: [string, string][] = [];
  for (const key of CAMPAIGN_KEYS) {
    const value = params.get(key)?.trim();
    if (value && isCampaignValue(value)) pairs.push([key, value]);
  }
  return pairs;
}

function isSignupPath(pathname: string): boolean {
  return pathname === SIGNUP_PATH || LOCALIZED_SIGNUP_PATH.test(pathname);
}

export function carriesCampaign(target: URL, pageOrigin: string, signupOrigins: readonly string[] = []): boolean {
  if (target.host === PUBLIC_DEMO_HOST) return true;
  const sameSite = target.origin === pageOrigin || signupOrigins.includes(target.origin);
  return sameSite && isSignupPath(target.pathname);
}

export function withCampaignParams(
  href: string,
  pageUrl: string,
  options: { signupOrigins?: readonly string[] } = {},
): string {
  let page: URL;
  let target: URL;
  try {
    page = new URL(pageUrl);
    target = new URL(href, page);
  } catch {
    return href;
  }

  const pairs = campaignParams(page.search);
  if (!pairs.length || !carriesCampaign(target, page.origin, options.signupOrigins)) return href;

  let changed = false;
  for (const [key, value] of pairs) {
    if (target.searchParams.has(key)) continue;
    target.searchParams.set(key, value);
    changed = true;
  }

  return changed ? target.toString() : href;
}

export function isSameSiteSignupLink(href: string, pageUrl: string): boolean {
  try {
    const page = new URL(pageUrl);
    const target = new URL(href, page);
    return target.origin === page.origin && isSignupPath(target.pathname);
  } catch {
    return false;
  }
}

export function signupLinkFromPage(
  href: string,
  pageUrl: string,
  options: { signupOrigins?: readonly string[] } = {},
): string {
  const carried = withCampaignParams(href, pageUrl, options);
  if (!isSameSiteSignupLink(carried, pageUrl)) return carried;

  const page = new URL(pageUrl);
  const target = new URL(carried, page);
  if (isSignupPath(page.pathname) || target.searchParams.has(SIGNUP_FROM_QUERY_PARAM)) return carried;

  target.searchParams.set(SIGNUP_FROM_QUERY_PARAM, page.pathname);
  return target.toString();
}
