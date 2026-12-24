import { PATHS_BEFORE_A_NAME, SHORTENED_PATHS } from "./shortened-paths";

import { scrubPrismaArgumentsFromMessage } from "@/core/errors/scrub-prisma-arguments";

const REDACTED = "[redacted]";
const ADDRESS_WITHOUT_SCHEME =
  /(?<![\w.@~#/-])(?:(?:\/\/)?[\w-]+(?:(?:\.[\w-]+)+(?::\d+)?|:\d+))?\/[^\s"'`<>()[\]{},;]*/g;
const NEVER_IN_AN_ADDRESS = /[\\^|]/;
const SCRIPT = /\.[cm]?[jt]sx?(?::\d+){0,2}$/i;
const LISTED_PATHS = SHORTENED_PATHS.map((path) => path.split("/"));

const identifier = /^[a-zA-Z0-9_-]{1,128}$/;

export function safeIdentifier(value: unknown): string | undefined {
  return typeof value === "string" && identifier.test(value) ? value : undefined;
}

function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function endsWithListedPath(names: readonly string[]): boolean {
  return LISTED_PATHS.some((listed) => {
    const start = names.length - listed.length;
    const isName = PATHS_BEFORE_A_NAME.includes(names[start - 1]);
    return start >= 0 && !isName && listed.every((part, index) => names[start + index] === part);
  });
}

function redactSecretPath(path: string): string {
  const segments = path.split("/").map(decodedSegment);
  if (SCRIPT.test(path)) return segments.join("/");
  const names = segments.map((segment) => segment.toLowerCase());
  return segments
    .map((segment, index) => {
      if (!segment || segment.startsWith("[")) return segment;
      const followsListedPath = endsWithListedPath(names.slice(0, index));
      return followsListedPath && !endsWithListedPath(names.slice(0, index + 1)) ? REDACTED : segment;
    })
    .join("/");
}

function redactAddress(address: string): string {
  const path = address.replace(/[?#].+$/, "");
  const redacted = redactSecretPath(path);
  if (redacted.includes(REDACTED)) return redacted;
  return NEVER_IN_AN_ADDRESS.test(path) ? address : path;
}

export function scrubErrorText(value: unknown, maxLength = 2000): string {
  return scrubPrismaArgumentsFromMessage(String(value ?? ""))
    .slice(0, maxLength)
    .replace(/https?:\/\/[^\s)\]}]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        return `${parsed.origin}${redactSecretPath(parsed.pathname)}`;
      } catch {
        return "[redacted URL]";
      }
    })
    .replace(ADDRESS_WITHOUT_SCHEME, redactAddress)
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[redacted email]")
    .replace(/\b(Bearer\s+|(?:password|token|secret|api[_-]?key)\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]")
    .slice(0, maxLength);
}

export function safeErrorPath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    return scrubErrorText(redactSecretPath(new URL(value, "https://errors.invalid").pathname), 500);
  } catch {
    return undefined;
  }
}
