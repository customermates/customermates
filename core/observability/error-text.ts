import { SHORTENED_PATH_SEGMENTS } from "./shortened-paths";

import { scrubPrismaArgumentsFromMessage } from "@/core/errors/scrub-prisma-arguments";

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

function isToken(segment: string, index: number, segments: string[]): boolean {
  const previous = segments[index - 1];
  const previousIsWorkspace = segments[index - 2] === "w";
  if (!segment || !previous || previousIsWorkspace || segment.startsWith("[")) return false;
  return SHORTENED_PATH_SEGMENTS.has(previous.toLowerCase()) && !SHORTENED_PATH_SEGMENTS.has(segment.toLowerCase());
}

function redactSecretPath(path: string): string {
  const segments = path.split("/").map(decodedSegment);
  return segments.map((segment, index) => (isToken(segment, index, segments) ? "[redacted]" : segment)).join("/");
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
