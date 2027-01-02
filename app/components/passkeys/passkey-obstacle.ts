import { browserSupportsWebAuthn } from "@simplewebauthn/browser";

export type PasskeyObstacle = "wrongAddress" | "unsupported";

export function passkeyObstacle(): PasskeyObstacle | null {
  if (browserSupportsWebAuthn()) return null;
  return globalThis.isSecureContext ? "unsupported" : "wrongAddress";
}

export function passkeyRefusal(error: unknown): "wrongAddress" | "notUsed" {
  return error instanceof Error && error.name === "SecurityError" ? "wrongAddress" : "notUsed";
}
