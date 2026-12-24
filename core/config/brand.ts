export const BRAND_NAME = "Customermates";
export const TITLE_SUFFIX = ` | ${BRAND_NAME}`;
export const BRAND_DOMAIN = "customermates.com";
export const SUPPORT_EMAIL = `mail@${BRAND_DOMAIN}`;
export const CLOUD_ORIGIN = `https://${BRAND_DOMAIN}`;
export const PUBLIC_DEMO_ORIGIN = `https://demo.${BRAND_DOMAIN}`;
export const BRAND_ICON_URL = `${CLOUD_ORIGIN}/images/email/customermates-icon@2x.png`;

export function productUserAgent(docsPage: string, purpose: string): string {
  return `${BRAND_NAME}/1.0 (+${CLOUD_ORIGIN}/docs/${docsPage}; ${purpose})`;
}
