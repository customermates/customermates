export const UNTRUSTED_RECORD_TEXT_OPEN = "<<<UNTRUSTED_RECORD_TEXT>>>";

export const UNTRUSTED_RECORD_TEXT_CLOSE = "<<<END_UNTRUSTED_RECORD_TEXT>>>";

const MARKED_SEGMENT = new RegExp(
  `${UNTRUSTED_RECORD_TEXT_OPEN}(?:(?!<{3}|>{3})[\\s\\S])*?${UNTRUSTED_RECORD_TEXT_CLOSE}`,
  "g",
);

export function neutraliseMarkerRuns(text: string): string {
  return text.replace(/<{3,}/g, (run) => "‹".repeat(run.length)).replace(/>{3,}/g, (run) => "›".repeat(run.length));
}

export function neutraliseForgedMarkers(text: string): string {
  if (!text.includes("<<<") && !text.includes(">>>")) return text;
  let result = "";
  let last = 0;
  for (const match of text.matchAll(MARKED_SEGMENT)) {
    result += neutraliseMarkerRuns(text.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return result + neutraliseMarkerRuns(text.slice(last));
}

export const MARKER_IN_INPUT_MESSAGE =
  "This value contains an untrusted-content marker copied from a tool result. Send the value without the markers.";

export function containsMarkerToken(text: string): boolean {
  return text.includes(UNTRUSTED_RECORD_TEXT_OPEN) || text.includes(UNTRUSTED_RECORD_TEXT_CLOSE);
}

export function markerTokenPath(value: unknown, path: Array<string | number> = []): Array<string | number> | null {
  if (typeof value === "string") return containsMarkerToken(value) ? path : null;
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = markerTokenPath(item, [...path, index]);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== "object" || value instanceof Date) return null;
  for (const [key, item] of Object.entries(value)) {
    if (containsMarkerToken(key)) return [...path, key];
    const found = markerTokenPath(item, [...path, key]);
    if (found) return found;
  }
  return null;
}

export function withoutForgedMarkers<T>(value: T): T {
  if (typeof value === "string") return neutraliseForgedMarkers(value) as T;
  if (Array.isArray(value)) return value.map(withoutForgedMarkers) as T;
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, withoutForgedMarkers(item)]),
  ) as T;
}
