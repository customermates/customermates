import { SIGNIN_PATH, SIGNUP_FROM_QUERY_PARAM, SIGNUP_PATH } from "@/core/acquisition/signup-link";
import { CONNECT_AGENT_PATH } from "@/core/agent-start/connect-agent-path";
import { PUBLIC_DEMO_ORIGIN } from "@/core/config/brand";

import { CAMPAIGN_QUERY_PARAMS, isCampaignValue } from "./campaign-query-params";

export type CampaignParam = [key: string, value: string];

type CarryOptions = { campaign?: readonly CampaignParam[]; signupOrigins?: readonly string[] };

const PUBLIC_DEMO_HOST = new URL(PUBLIC_DEMO_ORIGIN).host;
const CAMPAIGN_KEYS = Object.values(CAMPAIGN_QUERY_PARAMS);
const LOCALE_PREFIX = /^\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/iu;

export function campaignParams(search: string): CampaignParam[] {
  const params = new URLSearchParams(search);
  const pairs: CampaignParam[] = [];
  for (const key of CAMPAIGN_KEYS) {
    const value = params.get(key)?.trim();
    if (value && isCampaignValue(value)) pairs.push([key, value]);
  }
  return pairs;
}

function isSignupPath(pathname: string): boolean {
  return pathname.replace(LOCALE_PREFIX, "") === SIGNUP_PATH;
}

function isSigninPath(pathname: string): boolean {
  return pathname.replace(LOCALE_PREFIX, "") === SIGNIN_PATH;
}

function addCampaign(target: URL, campaign: readonly CampaignParam[]): boolean {
  let changed = false;
  for (const [key, value] of campaign) {
    if (target.searchParams.has(key)) continue;
    target.searchParams.set(key, value);
    changed = true;
  }
  return changed;
}

export function carriesCampaign(target: URL, pageOrigin: string, signupOrigins: readonly string[] = []): boolean {
  if (target.host === PUBLIC_DEMO_HOST) return true;
  const sameSite = target.origin === pageOrigin || signupOrigins.includes(target.origin);
  return sameSite && (isSignupPath(target.pathname) || isSigninPath(target.pathname));
}

export function withCampaignParams(href: string, pageUrl: string, options: CarryOptions = {}): string {
  let page: URL;
  let target: URL;
  try {
    page = new URL(pageUrl);
    target = new URL(href, page);
  } catch {
    return href;
  }

  const campaign = options.campaign ?? campaignParams(page.search);
  if (!campaign.length || !carriesCampaign(target, page.origin, options.signupOrigins)) return href;

  return addCampaign(target, campaign) ? target.toString() : href;
}

export function pathWithCampaign(path: string, campaign: readonly CampaignParam[]): string {
  const base = "https://internal.invalid";
  const target = new URL(path, base);
  if (target.origin !== base || !addCampaign(target, campaign)) return path;
  return `${target.pathname}${target.search}${target.hash}`;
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

export function isSameSiteAgentLink(href: string, pageUrl: string): boolean {
  try {
    const page = new URL(pageUrl);
    const target = new URL(href, page);
    return target.origin === page.origin && target.pathname.replace(LOCALE_PREFIX, "") === CONNECT_AGENT_PATH;
  } catch {
    return false;
  }
}

export function isSameSiteCampaignLink(href: string, pageUrl: string): boolean {
  if (isSameSiteSignupLink(href, pageUrl)) return true;
  try {
    const page = new URL(pageUrl);
    const target = new URL(href, page);
    return target.origin === page.origin && isSigninPath(target.pathname) && campaignParams(target.search).length > 0;
  } catch {
    return false;
  }
}

export function signupLinkFromPage(href: string, pageUrl: string, options: CarryOptions = {}): string {
  const carried = withCampaignParams(href, pageUrl, options);
  if (!isSameSiteSignupLink(carried, pageUrl)) return carried;

  const page = new URL(pageUrl);
  const target = new URL(carried, page);
  if (isSignupPath(page.pathname) || target.searchParams.has(SIGNUP_FROM_QUERY_PARAM)) return carried;

  target.searchParams.set(SIGNUP_FROM_QUERY_PARAM, page.pathname);
  return target.toString();
}
