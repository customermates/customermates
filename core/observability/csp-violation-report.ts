export const CSP_REPORT_MAX_BYTES = 32_000;

export const CSP_REPORT_MAX_VIOLATIONS = 20;

export const CSP_REPORT_CONTENT_TYPES = ["application/csp-report", "application/reports+json", "application/json"];

export type CspViolation = {
  directive: string;
  blocked: string;
  documentPath: string;
  disposition?: "enforce" | "report";
};

const SOURCE_KEYWORDS = new Set([
  "inline",
  "eval",
  "wasm-eval",
  "data",
  "blob",
  "self",
  "trusted-types-policy",
  "trusted-types-sink",
]);
const NETWORK_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);
const DIRECTIVE = /^[a-z][a-z-]{0,39}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const OPAQUE_SEGMENT = /^[A-Za-z0-9_-]{20,}$/u;
const PATH_SEGMENTS = 12;

function text(value: unknown, max = 2_000): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
}

function parsedUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function documentPath(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const url = parsedUrl(raw);
  if (!url) return null;
  if (url.protocol === "about:")
    return url.pathname === "srcdoc" || url.pathname === "blank" ? `about:${url.pathname}` : "about:";
  if (url.protocol !== "http:" && url.protocol !== "https:") return url.protocol;
  const segments = url.pathname.split("/").filter(Boolean).slice(0, PATH_SEGMENTS);
  const normalized = segments.map((segment, index) => {
    if (segments[index - 1] === "w") return ":workspace";
    if (UUID.test(segment)) return ":id";
    if (
      OPAQUE_SEGMENT.test(segment) ||
      (/\d/u.test(segment) && segment.length > 3) ||
      segment.includes("%") ||
      segment.includes("@")
    )
      return ":value";
    return segment.slice(0, 60);
  });
  return `/${normalized.join("/")}`;
}

function blockedSource(value: unknown, framed: boolean): string | null {
  const raw = text(value);
  if (!raw) return null;
  const keyword = raw.toLowerCase();
  if (SOURCE_KEYWORDS.has(keyword)) return keyword;
  const url = parsedUrl(raw);
  if (!url) return "other";
  if (!NETWORK_PROTOCOLS.has(url.protocol)) return url.protocol.slice(0, 40);
  return framed ? url.protocol : url.origin.slice(0, 200);
}

function directive(effective: unknown, violated: unknown): string | null {
  const value = text(effective, 200) ?? text(violated, 200)?.split(" ")[0] ?? null;
  return value && DIRECTIVE.test(value) ? value : null;
}

function disposition(value: unknown): CspViolation["disposition"] {
  return value === "enforce" || value === "report" ? value : undefined;
}

function violation(fields: {
  document: unknown;
  blocked: unknown;
  effectiveDirective: unknown;
  violatedDirective?: unknown;
  disposition: unknown;
}): CspViolation | null {
  const path = documentPath(fields.document);
  const effective = directive(fields.effectiveDirective, fields.violatedDirective);
  if (!path || !effective) return null;
  const blocked = blockedSource(fields.blocked, path.startsWith("about:"));
  if (!blocked) return null;
  const mode = disposition(fields.disposition);
  return { directive: effective, blocked, documentPath: path, ...(mode ? { disposition: mode } : {}) };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function reportUriViolation(payload: unknown): CspViolation | null {
  const body = record(record(payload)?.["csp-report"]);
  if (!body) return null;
  return violation({
    document: body["document-uri"],
    blocked: body["blocked-uri"],
    effectiveDirective: body["effective-directive"],
    violatedDirective: body["violated-directive"],
    disposition: body.disposition,
  });
}

function reportingApiViolation(entry: unknown): CspViolation | null {
  const report = record(entry);
  if (report?.type !== "csp-violation") return null;
  const body = record(report.body);
  if (!body) return null;
  return violation({
    document: body.documentURL ?? report.url,
    blocked: body.blockedURL,
    effectiveDirective: body.effectiveDirective,
    disposition: body.disposition,
  });
}

export function cspViolations(payload: unknown): CspViolation[] {
  const found = Array.isArray(payload)
    ? payload.slice(0, CSP_REPORT_MAX_VIOLATIONS).map(reportingApiViolation)
    : [reportUriViolation(payload)];
  const unique = new Map<string, CspViolation>();
  for (const item of found) if (item) unique.set(cspViolationKey(item), item);
  return [...unique.values()];
}

export function cspViolationKey(item: CspViolation): string {
  return `${item.directive} ${item.blocked} ${item.documentPath}`;
}
