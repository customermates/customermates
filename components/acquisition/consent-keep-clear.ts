export const CONSENT_KEEP_CLEAR = { "data-consent-keep-clear": "" } as const;

export const CONSENT_KEEP_CLEAR_SELECTOR = [
  "[data-consent-keep-clear]",
  ".mk-button-primary",
  'form button[type="submit"]',
].join(", ");
