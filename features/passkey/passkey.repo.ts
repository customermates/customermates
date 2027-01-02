import type { PasskeyDto } from "./passkey.schema";

export type StoredPasskey = PasskeyDto & {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
};

export type NewPasskey = Pick<StoredPasskey, "credentialId" | "publicKey" | "counter" | "transports" | "name">;

export type PasskeyPurpose = "registration" | "confirmation";

export type PasskeyConfirmation = { passkeyId: string; confirmedAt: Date };

export type PasskeySessionOfLogin = { authUserId: string; sessionId: string };

export abstract class PasskeyRepo {
  abstract findPasskeysOfLogin(authUserId: string): Promise<StoredPasskey[]>;
  abstract createPasskey(authUserId: string, passkey: NewPasskey): Promise<StoredPasskey | null>;
  abstract deletePasskey(authUserId: string, id: string): Promise<StoredPasskey | null>;
  abstract deletePasskeysOfLogin(authUserId: string): Promise<number>;
  abstract saveChallenge(sessionId: string, purpose: PasskeyPurpose, challenge: string, expiresAt: Date): Promise<void>;
  abstract takeChallenge(sessionId: string, purpose: PasskeyPurpose, now: Date): Promise<string | null>;
  abstract holdSession(sessionId: string): Promise<boolean>;
  abstract saveConfirmation(
    login: PasskeySessionOfLogin,
    confirmation: PasskeyConfirmation,
    counter: number,
  ): Promise<boolean>;
  abstract findConfirmation(sessionId: string, since: Date): Promise<PasskeyConfirmation | null>;
}
