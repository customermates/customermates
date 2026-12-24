import { createHash, createHmac } from "node:crypto";

import { constantTimeEqual } from "@/core/security/constant-time-equal";

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function purposeSigningSecret(purpose: string, secret: string | undefined): string | null {
  const trimmed = secret?.trim();
  return trimmed ? `${purpose}:v1:${trimmed}` : null;
}

export function hmacSha256Hex(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

export function verifyHmacSha256Hex(secret: string, data: string, signatureHex: string): boolean {
  return constantTimeEqual(signatureHex, hmacSha256Hex(secret, data));
}
