import { CONNECT_AGENT_PATH } from "@/core/agent-start/connect-agent-path";
import { stripLocalePrefix } from "@/i18n/locale-paths";

const INTERNAL_BASE = "https://internal.invalid";
const MAX_LENGTH = 2048;
const WAYS_BACK = new Set(["/api/auth/mcp/authorize", CONNECT_AGENT_PATH]);

export function signUpWayBack(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > MAX_LENGTH) return undefined;
  if (!URL.canParse(value, INTERNAL_BASE)) return undefined;
  const { origin, pathname, search } = new URL(value, INTERNAL_BASE);
  return origin === INTERNAL_BASE && WAYS_BACK.has(stripLocalePrefix(pathname)) ? `${pathname}${search}` : undefined;
}

export function pathWithWayBack(path: string, wayBack: string | undefined): string {
  return wayBack ? `${path}?callbackURL=${encodeURIComponent(wayBack)}` : path;
}
