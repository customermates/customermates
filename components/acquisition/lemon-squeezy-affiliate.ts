export const LEMON_SQUEEZY_AFFILIATE_SCRIPT_SRC = "https://lmsqueezy.com/affiliate.js";
export const LEMON_SQUEEZY_AFFILIATE_STORE = "customermates";
export const LEMON_SQUEEZY_REFERRAL_PARAM = "aff";

export function hasLemonSqueezyReferral(search: string): boolean {
  return new URLSearchParams(search).has(LEMON_SQUEEZY_REFERRAL_PARAM);
}

export function loadLemonSqueezyAffiliateOnReferral(win: Window, doc: Document): void {
  if (!hasLemonSqueezyReferral(win.location.search)) return;
  if (doc.querySelector(`script[src="${LEMON_SQUEEZY_AFFILIATE_SCRIPT_SRC}"]`)) return;

  Object.assign(win, { lemonSqueezyAffiliateConfig: { store: LEMON_SQUEEZY_AFFILIATE_STORE } });
  const script = doc.createElement("script");
  script.src = LEMON_SQUEEZY_AFFILIATE_SCRIPT_SRC;
  script.async = true;
  doc.body.appendChild(script);
}
