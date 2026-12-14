import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  INCOMING_WEBHOOK_BODY_ONLY_SIGNATURE_ACCEPTED_UNTIL,
  INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS,
  checkIncomingWebhookSignature,
  incomingWebhookBodyOnlySignature,
  incomingWebhookSignature,
  incomingWebhookSignatureHeader,
} from "../incoming-webhook-signature";

const SECRET = "shared";
const body = JSON.stringify({ hello: "world" });
const now = new Date("2026-12-14T10:00:00.000Z");
const nowSeconds = Math.floor(now.getTime() / 1000);
const afterBodyOnlyEnds = new Date("2027-04-01T00:00:00.000Z");
const lastBodyOnlyMoment = new Date("2027-03-31T23:59:59.999Z");

describe("timestamped incoming webhook signature", () => {
  it("is the hex HMAC-SHA256 of the timestamp, a dot and the raw body", () => {
    const expected = createHmac("sha256", SECRET).update(`${nowSeconds}.${body}`).digest("hex");

    expect(incomingWebhookSignature(SECRET, nowSeconds, body)).toBe(expected);
    expect(incomingWebhookSignatureHeader(SECRET, nowSeconds, body)).toBe(`t=${nowSeconds},v1=${expected}`);
  });

  it("accepts a header signed now", () => {
    const header = incomingWebhookSignatureHeader(SECRET, nowSeconds, body);

    expect(checkIncomingWebhookSignature(SECRET, body, header, now)).toBe("valid");
  });

  it("accepts spaces, upper case hex, extra v1 entries and unknown keys", () => {
    const signature = incomingWebhookSignature(SECRET, nowSeconds, body);
    const header = ` t=${nowSeconds}, v1=${"0".repeat(64)}, v1=${signature.toUpperCase()}, v0=ignored `;

    expect(checkIncomingWebhookSignature(SECRET, body, header, now)).toBe("valid");
  });

  it.each([
    ["exactly five minutes ago", -INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS, "valid"],
    ["exactly five minutes ahead", INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS, "valid"],
    ["more than five minutes ago", -INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS - 1, "timestamp_out_of_range"],
    ["more than five minutes ahead", INCOMING_WEBHOOK_SIGNATURE_TOLERANCE_SECONDS + 1, "timestamp_out_of_range"],
    ["a day ago", -86_400, "timestamp_out_of_range"],
  ])("judges a correct signature made %s", (_name, offset, outcome) => {
    const header = incomingWebhookSignatureHeader(SECRET, nowSeconds + offset, body);

    expect(checkIncomingWebhookSignature(SECRET, body, header, now)).toBe(outcome);
  });

  it("refuses a changed body, a foreign secret and a timestamp moved after signing", () => {
    const header = incomingWebhookSignatureHeader(SECRET, nowSeconds, body);
    const signature = incomingWebhookSignature(SECRET, nowSeconds - 3_600, body);

    expect(checkIncomingWebhookSignature(SECRET, `${body} `, header, now)).toBe("invalid");
    expect(checkIncomingWebhookSignature(SECRET, body.replace("world", "earth"), header, now)).toBe("invalid");
    expect(checkIncomingWebhookSignature("other", body, header, now)).toBe("invalid");
    expect(checkIncomingWebhookSignature(SECRET, body, `t=${nowSeconds},v1=${signature}`, now)).toBe("invalid");
  });

  it.each([
    ["no v1", `t=${nowSeconds}`],
    ["a v1 that is not hex", `t=${nowSeconds},v1=xyz`],
    ["a timestamp that is not a number", `t=soon,v1=${"a".repeat(64)}`],
    ["two timestamps", `t=${nowSeconds},t=${nowSeconds},v1=${"a".repeat(64)}`],
    ["a timestamp in milliseconds", `t=${now.getTime()},v1=${"a".repeat(64)}`],
  ])("refuses a header with %s", (_name, header) => {
    expect(checkIncomingWebhookSignature(SECRET, body, header, now)).toBe("invalid");
  });

  it("refuses a missing or empty header", () => {
    expect(checkIncomingWebhookSignature(SECRET, body, null, now)).toBe("invalid");
    expect(checkIncomingWebhookSignature(SECRET, body, "  ", now)).toBe("invalid");
  });

  it("signs the raw bytes, not their lossy decoding", () => {
    const raw = new Uint8Array([0x7b, 0xff, 0x7d]);

    expect(incomingWebhookSignature(SECRET, nowSeconds, new TextEncoder().encode(body))).toBe(
      incomingWebhookSignature(SECRET, nowSeconds, body),
    );
    expect(
      checkIncomingWebhookSignature(SECRET, raw, incomingWebhookSignatureHeader(SECRET, nowSeconds, raw), now),
    ).toBe("valid");
    expect(
      checkIncomingWebhookSignature(
        SECRET,
        raw,
        incomingWebhookSignatureHeader(SECRET, nowSeconds, new TextDecoder().decode(raw)),
        now,
      ),
    ).toBe("invalid");
  });
});

describe("body-only incoming webhook signature", () => {
  const signature = incomingWebhookBodyOnlySignature(SECRET, body);

  it("ends on 31 March 2027", () => {
    expect(INCOMING_WEBHOOK_BODY_ONLY_SIGNATURE_ACCEPTED_UNTIL.toISOString()).toBe("2027-04-01T00:00:00.000Z");
  });

  it("is still accepted before the end date, with or without a sha256= prefix", () => {
    expect(checkIncomingWebhookSignature(SECRET, body, signature, now)).toBe("valid");
    expect(checkIncomingWebhookSignature(SECRET, body, `sha256=${signature}`, now)).toBe("valid");
    expect(checkIncomingWebhookSignature(SECRET, body, ` SHA256=${signature.toUpperCase()} `, now)).toBe("valid");
    expect(checkIncomingWebhookSignature(SECRET, body, signature, lastBodyOnlyMoment)).toBe("valid");
  });

  it("refuses a wrong body-only signature before the end date", () => {
    expect(checkIncomingWebhookSignature(SECRET, body, "abc", now)).toBe("invalid");
    expect(checkIncomingWebhookSignature("other", body, signature, now)).toBe("invalid");
    expect(checkIncomingWebhookSignature(SECRET, `${body} `, signature, now)).toBe("invalid");
  });

  it("asks for a timestamp once the end date has passed, even when the body-only signature is correct", () => {
    expect(checkIncomingWebhookSignature(SECRET, body, signature, afterBodyOnlyEnds)).toBe("timestamp_required");
    expect(checkIncomingWebhookSignature(SECRET, body, `sha256=${signature}`, afterBodyOnlyEnds)).toBe(
      "timestamp_required",
    );
  });

  it("keeps accepting the timestamped format after the end date", () => {
    const signedAt = Math.floor(afterBodyOnlyEnds.getTime() / 1000);
    const header = incomingWebhookSignatureHeader(SECRET, signedAt, body);

    expect(checkIncomingWebhookSignature(SECRET, body, header, afterBodyOnlyEnds)).toBe("valid");
  });
});
