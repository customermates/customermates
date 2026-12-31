import type { NewPasskey, PasskeyPurpose, StoredPasskey } from "./passkey.repo";
import type {
  PasskeyConfirmationOptions,
  PasskeyConfirmationResponse,
  PasskeyRegistrationOptions,
  PasskeyRegistrationResponse,
} from "./passkey.schema";

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";

import { BRAND_NAME } from "@/core/config/brand";
import { logRuntimeEvent } from "@/core/utils/audit-log";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { PASSKEY_CHALLENGE_MS } from "./passkey.schema";

type KnownPasskey = Pick<StoredPasskey, "credentialId" | "transports">;

const UNVERIFIED_REASONS = [
  [/^Unexpected \w+ response type/, "purpose"],
  [/^Unexpected \w+ response challenge/, "challenge"],
  [/^(?:Unexpected|Detected) (?!tokenBinding)[^"]* origin/, "address"],
  [/^Unexpected RP ID hash/, "domain"],
  [/^User /, "person"],
  [/^Response counter value/, "counter"],
] as const;

function unverifiedReason(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return UNVERIFIED_REASONS.find(([pattern]) => pattern.test(message))?.[1] ?? "other";
}

function logUnverified(purpose: PasskeyPurpose, reason: ReturnType<typeof unverifiedReason> | "signature") {
  logRuntimeEvent({ level: "info", kind: "passkey-unverified", at: new Date().toISOString(), purpose, reason });
}

function descriptors(passkeys: KnownPasskey[]) {
  return passkeys.map(({ credentialId, transports }) => ({ id: credentialId, transports }));
}

export class PasskeyCeremonyService {
  private readonly origin: string;
  private readonly domain: string;

  constructor(baseUrl: string) {
    const { origin, hostname } = new URL(baseUrl);
    this.origin = origin;
    this.domain = hostname;
  }

  registrationOptions(
    login: { authUserId: string; email: string },
    passkeys: KnownPasskey[],
  ): Promise<PasskeyRegistrationOptions> {
    return generateRegistrationOptions({
      rpName: BRAND_NAME,
      rpID: this.domain,
      userID: new Uint8Array(new TextEncoder().encode(login.authUserId)),
      userName: login.email,
      timeout: PASSKEY_CHALLENGE_MS,
      excludeCredentials: descriptors(passkeys),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    });
  }

  refusal({ response }: PasskeyRegistrationResponse | PasskeyConfirmationResponse) {
    try {
      const { origin } = decodeClientDataJSON(response.clientDataJSON);
      return origin === this.origin ? CustomErrorCode.passkeyNotAccepted : CustomErrorCode.passkeyWrongAddress;
    } catch {
      return CustomErrorCode.passkeyNotAccepted;
    }
  }

  confirmationOptions(passkeys: KnownPasskey[]): Promise<PasskeyConfirmationOptions> {
    return generateAuthenticationOptions({
      rpID: this.domain,
      timeout: PASSKEY_CHALLENGE_MS,
      allowCredentials: descriptors(passkeys),
      userVerification: "required",
    });
  }

  async registered(response: PasskeyRegistrationResponse, challenge: string): Promise<Omit<NewPasskey, "name"> | null> {
    try {
      const { registrationInfo } = await verifyRegistrationResponse({
        response: { ...response, clientExtensionResults: {} },
        expectedChallenge: challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.domain,
        requireUserVerification: true,
      });
      if (!registrationInfo) {
        logUnverified("registration", "signature");
        return null;
      }
      const { id, publicKey, counter } = registrationInfo.credential;
      return { credentialId: id, publicKey, counter, transports: response.response.transports ?? [] };
    } catch (error) {
      logUnverified("registration", unverifiedReason(error));
      return null;
    }
  }

  async confirmedCounter(
    response: PasskeyConfirmationResponse,
    challenge: string,
    passkey: StoredPasskey,
  ): Promise<number | null> {
    try {
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response: { ...response, clientExtensionResults: {} },
        expectedChallenge: challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.domain,
        credential: {
          id: passkey.credentialId,
          publicKey: passkey.publicKey,
          counter: passkey.counter,
          transports: passkey.transports,
        },
        requireUserVerification: true,
      });
      if (verified) return authenticationInfo.newCounter;
      logUnverified("confirmation", "signature");
      return null;
    } catch (error) {
      logUnverified("confirmation", unverifiedReason(error));
      return null;
    }
  }
}
