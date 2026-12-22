import { verifyHmacSha256Hex } from "@/core/utils/hmac";

export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

const SIGNATURE_HEX = /^[0-9a-f]{64}$/;

export function verifyStripeSignature(input: {
  secret: string;
  payload: string;
  header: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of input.header.split(",")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t" && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === "v1" && SIGNATURE_HEX.test(value)) signatures.push(value);
  }
  if (timestamp === null || signatures.length === 0) return false;

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > (input.toleranceSeconds ?? STRIPE_SIGNATURE_TOLERANCE_SECONDS)) return false;

  const signed = `${timestamp}.${input.payload}`;
  return signatures.some((signature) => verifyHmacSha256Hex(input.secret, signed, signature));
}
