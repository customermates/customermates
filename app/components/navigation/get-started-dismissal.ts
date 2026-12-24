const STORAGE_KEY_PREFIX = "customermates:get-started-dismissed:";
const COOKIE_NAME_PREFIX = "get_started_dismissed_";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function getStartedDismissedCookieName(workspaceKey: string): string {
  return `${COOKIE_NAME_PREFIX}${workspaceKey}`;
}

export function wasGetStartedDismissed(workspaceKey: string): boolean {
  try {
    return window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${workspaceKey}`) === "1";
  } catch {
    return false;
  }
}

export function rememberGetStartedDismissed(workspaceKey: string): void {
  document.cookie = `${getStartedDismissedCookieName(workspaceKey)}=true; path=/; max-age=${COOKIE_MAX_AGE}`;
  try {
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${workspaceKey}`, "1");
  } catch {
    return;
  }
}
