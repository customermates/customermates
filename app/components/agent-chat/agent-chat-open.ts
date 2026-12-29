const OPEN_PARAM = "agentChat";
const COOKIE_NAME_PREFIX = "assistant_open_";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseAgentChatOpenOverride(params: Pick<URLSearchParams, "getAll">): boolean | null {
  const values = params.getAll(OPEN_PARAM);
  if (values.length !== 1) return null;
  if (values[0] === "open") return true;
  if (values[0] === "closed") return false;
  return null;
}

export function agentChatOpenCookieName(workspaceKey: string): string {
  return `${COOKIE_NAME_PREFIX}${workspaceKey}`;
}

export function agentChatOpenCookie(workspaceKey: string, open: boolean): string {
  return `${agentChatOpenCookieName(workspaceKey)}=${open}; path=/; max-age=${COOKIE_MAX_AGE}`;
}
