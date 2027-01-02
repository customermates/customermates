import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import type { Data } from "@/core/validation/validation.utils";

import { z } from "zod";

import { MINUTE_MS } from "@/core/utils/date";

export const PASSKEY_NAME_MAX_LENGTH = 100;
export const PASSKEY_LIMIT = 20;
export const PASSKEY_CHALLENGE_MS = 5 * MINUTE_MS;
export const PASSKEY_CONFIRMATION_MS = 15 * MINUTE_MS;
export const FRESH_SIGN_IN_MS = 15 * MINUTE_MS;

export const PasskeySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    createdAt: z.date(),
    lastUsedAt: z.date().nullable(),
  })
  .strict();
export type PasskeyDto = Data<typeof PasskeySchema>;

export const PasskeysSchema = z.object({ passkeys: z.array(PasskeySchema), freshSignIn: z.boolean() }).strict();
export type Passkeys = Data<typeof PasskeysSchema>;

const Base64UrlSchema = z
  .string()
  .min(1)
  .max(65_536)
  .regex(/^[A-Za-z0-9_-]+$/u);

const CredentialSchema = z.object({
  id: Base64UrlSchema,
  rawId: Base64UrlSchema,
  type: z.literal("public-key"),
});

const RegistrationResponseSchema = CredentialSchema.extend({
  response: z.object({
    clientDataJSON: Base64UrlSchema,
    attestationObject: Base64UrlSchema,
    transports: z.array(z.string().min(1).max(32)).max(10).optional(),
  }),
});
export type PasskeyRegistrationResponse = Data<typeof RegistrationResponseSchema>;

const ConfirmationResponseSchema = CredentialSchema.extend({
  response: z.object({
    clientDataJSON: Base64UrlSchema,
    authenticatorData: Base64UrlSchema,
    signature: Base64UrlSchema,
  }),
});
export type PasskeyConfirmationResponse = Data<typeof ConfirmationResponseSchema>;

export const StartPasskeyRegistrationSchema = z
  .object({ name: z.string().trim().min(1).max(PASSKEY_NAME_MAX_LENGTH) })
  .strict();
export type StartPasskeyRegistrationData = Data<typeof StartPasskeyRegistrationSchema>;

export const FinishPasskeyRegistrationSchema = StartPasskeyRegistrationSchema.extend({
  response: RegistrationResponseSchema,
}).strict();
export type FinishPasskeyRegistrationData = Data<typeof FinishPasskeyRegistrationSchema>;

export const RemovePasskeySchema = z.object({ id: z.uuid() }).strict();
export type RemovePasskeyData = Data<typeof RemovePasskeySchema>;

export const FinishPasskeyConfirmationSchema = z.object({ response: ConfirmationResponseSchema }).strict();
export type FinishPasskeyConfirmationData = Data<typeof FinishPasskeyConfirmationSchema>;

export const PasskeyCeremonyOptionsSchema = z.looseObject({ challenge: Base64UrlSchema });
export type PasskeyRegistrationOptions = PublicKeyCredentialCreationOptionsJSON;
export type PasskeyConfirmationOptions = PublicKeyCredentialRequestOptionsJSON;
