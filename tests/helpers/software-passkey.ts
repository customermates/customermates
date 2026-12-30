import type {
  PasskeyConfirmationOptions,
  PasskeyConfirmationResponse,
  PasskeyRegistrationOptions,
  PasskeyRegistrationResponse,
} from "@/features/passkey/passkey.schema";

import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

import { isoCBOR } from "@simplewebauthn/server/helpers";

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const CREDENTIAL_INCLUDED = 0x40;

type SoftwarePasskeyOptions = { origin: string; userVerified?: boolean };

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest();
const base64Url = (value: Uint8Array | string) => Buffer.from(value).toString("base64url");

function cbor(value: unknown): Buffer {
  return Buffer.from(isoCBOR.encode(value as Parameters<typeof isoCBOR.encode>[0]));
}

/**
 * A device with one passkey, in software: it answers the options a server sends the way a browser and its
 * authenticator do, so a test can register a passkey and confirm with it without a browser or a real device.
 * A test changes `device` to let it answer wrongly.
 */
export function createSoftwarePasskey({ origin, userVerified = true }: SoftwarePasskeyOptions) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { x, y } = publicKey.export({ format: "jwk" });
  const credentialId = randomBytes(32);
  const id = base64Url(credentialId);
  const device = { origin, userVerified, counter: 0 };

  const clientData = (type: "webauthn.create" | "webauthn.get", challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: device.origin, crossOrigin: false }));

  const authenticatorData = (domain: string, flags: number, credential: Buffer = Buffer.alloc(0)) => {
    const signCount = Buffer.alloc(4);
    signCount.writeUInt32BE(device.counter);
    return Buffer.concat([
      sha256(domain),
      Buffer.from([flags | USER_PRESENT | (device.userVerified ? USER_VERIFIED : 0)]),
      signCount,
      credential,
    ]);
  };

  return {
    id,
    device,

    register(options: PasskeyRegistrationOptions): PasskeyRegistrationResponse {
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(credentialId.length);
      const key = new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(x as string, "base64url"))],
        [-3, new Uint8Array(Buffer.from(y as string, "base64url"))],
      ]);
      const authData = authenticatorData(
        options.rp.id ?? new URL(origin).hostname,
        CREDENTIAL_INCLUDED,
        Buffer.concat([Buffer.alloc(16), idLength, credentialId, cbor(key)]),
      );
      const attestation = new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", new Uint8Array(authData)],
      ]);
      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: base64Url(clientData("webauthn.create", options.challenge)),
          attestationObject: base64Url(cbor(attestation)),
          transports: ["internal"],
        },
      };
    },

    confirm(options: PasskeyConfirmationOptions): PasskeyConfirmationResponse {
      device.counter += 1;
      const authData = authenticatorData(options.rpId ?? new URL(origin).hostname, 0);
      const client = clientData("webauthn.get", options.challenge);
      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: base64Url(client),
          authenticatorData: base64Url(authData),
          signature: base64Url(sign("sha256", Buffer.concat([authData, sha256(client)]), privateKey)),
        },
      };
    },
  };
}

export type SoftwarePasskey = ReturnType<typeof createSoftwarePasskey>;
