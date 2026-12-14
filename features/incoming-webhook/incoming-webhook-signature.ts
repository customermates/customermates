import { createHmac, timingSafeEqual } from "node:crypto";

export const INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export const INCOMING_WEBHOOK_BODY_ONLY_SIGNATURE_ACCEPTED_UNTIL = new Date("2027-04-01T00:00:00.000Z");

export type IncomingWebhookSignatureCheck = "valid" | "invalid" | "timestamp_out_of_range" | "timestamp_required";

const HEX_DIGEST = /^[0-9a-f]{64}$/u;
const UNIX_SECONDS = /^\d{1,12}$/u;

function digestsEqual(given: string, expected: string): boolean {
  const left = Buffer.from(given, "utf8");
  const right = Buffer.from(expected, "utf8");
  return left.length === right.length && timingSafeEqual(new Uint8Array(left), new Uint8Array(right));
}

function update(hmac: ReturnType<typeof createHmac>, body: string | Uint8Array) {
  return typeof body === "string" ? hmac.update(body, "utf8") : hmac.update(body);
}

export function incomingWebhookSignature(secret: string, timestamp: number, body: string | Uint8Array): string {
  return update(createHmac("sha256", secret).update(`${timestamp}.`, "utf8"), body).digest("hex");
}

export function incomingWebhookSignatureHeader(secret: string, timestamp: number, body: string | Uint8Array): string {
  return `t=${timestamp},v1=${incomingWebhookSignature(secret, timestamp, body)}`;
}

export function incomingWebhookBodyOnlySignature(secret: string, body: string | Uint8Array): string {
  return update(createHmac("sha256", secret), body).digest("hex");
}

function headerParts(header: string): Array<[string, string]> {
  return header.split(",").map((part) => {
    const separator = part.indexOf("=");
    return separator < 0
      ? [part.trim().toLowerCase(), ""]
      : [part.slice(0, separator).trim().toLowerCase(), part.slice(separator + 1).trim()];
  });
}

function checkTimestampedSignature(
  secret: string,
  body: string | Uint8Array,
  parts: Array<[string, string]>,
  now: Date,
): IncomingWebhookSignatureCheck {
  const timestamps = parts.filter(([key]) => key === "t").map(([, value]) => value);
  if (timestamps.length !== 1 || !UNIX_SECONDS.test(timestamps[0])) return "invalid";
  const timestamp = Number(timestamps[0]);
  const candidates = parts
    .filter(([key]) => key === "v1")
    .map(([, value]) => value.toLowerCase())
    .filter((value) => HEX_DIGEST.test(value));
  if (candidates.length === 0) return "invalid";

  const expected = incomingWebhookSignature(secret, timestamp, body);
  let matched = false;
  for (const candidate of candidates) matched = digestsEqual(candidate, expected) || matched;
  if (!matched) return "invalid";

  const skew = Math.abs(Math.floor(now.getTime() / 1000) - timestamp);
  return skew <= INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS ? "valid" : "timestamp_out_of_range";
}

function checkBodyOnlySignature(
  secret: string,
  body: string | Uint8Array,
  header: string,
  now: Date,
): IncomingWebhookSignatureCheck {
  if (now.getTime() >= INCOMING_WEBHOOK_BODY_ONLY_SIGNATURE_ACCEPTED_UNTIL.getTime()) return "timestamp_required";
  const given = header.replace(/^sha256=/iu, "").toLowerCase();
  if (!HEX_DIGEST.test(given)) return "invalid";
  return digestsEqual(given, incomingWebhookBodyOnlySignature(secret, body)) ? "valid" : "invalid";
}

export function checkIncomingWebhookSignature(
  secret: string,
  body: string | Uint8Array,
  header: string | null | undefined,
  now: Date,
): IncomingWebhookSignatureCheck {
  const value = header?.trim();
  if (!value) return "invalid";
  const parts = headerParts(value);
  if (parts.some(([key]) => key === "t")) return checkTimestampedSignature(secret, body, parts, now);
  return checkBodyOnlySignature(secret, body, value, now);
}
