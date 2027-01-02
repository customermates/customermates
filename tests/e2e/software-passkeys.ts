import type { BrowserContext } from "@playwright/test";
import type { SoftwarePasskey } from "../helpers/software-passkey";

import { createSoftwarePasskey } from "../helpers/software-passkey";
import { localE2eEnvironment } from "./local-environment";

/**
 * Answers passkey requests of every page of the context in software. The app under test runs on an IP address, for
 * which a browser refuses passkeys, so navigator.credentials is replaced and the server checks real signatures.
 */
export async function useSoftwarePasskeys(context: BrowserContext) {
  const { origin } = new URL(localE2eEnvironment().baseUrl);
  const devices: SoftwarePasskey[] = [];
  let declineNext = false;

  await context.exposeFunction("softwarePasskeyRegister", (challenge: string, domain: string) => {
    const device = createSoftwarePasskey({ origin });
    devices.push(device);
    return device.register({ challenge, rp: { id: domain, name: domain } } as Parameters<typeof device.register>[0]);
  });
  await context.exposeFunction("softwarePasskeyConfirm", (challenge: string, domain: string, allowed: string[]) => {
    const device = devices.find(({ id }) => allowed.includes(id));
    if (declineNext || !device) {
      declineNext = false;
      return null;
    }
    return device.confirm({ challenge, rpId: domain });
  });

  await context.addInitScript(() => {
    type Answer = { id: string; response: Record<string, string> } | null;
    const software = window as unknown as {
      softwarePasskeyRegister: (challenge: string, domain: string) => Promise<Answer>;
      softwarePasskeyConfirm: (challenge: string, domain: string, allowed: string[]) => Promise<Answer>;
    };
    const encode = (buffer: BufferSource) => {
      const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer);
      return btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
    };
    const decode = (text: string) =>
      Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0)).buffer;
    const credential = (answer: Answer) => {
      if (!answer) throw new DOMException("The request was declined", "NotAllowedError");
      const { transports: _transports, ...fields } = answer.response;
      const response = Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, decode(value)]));
      return {
        id: answer.id,
        rawId: decode(answer.id),
        type: "public-key",
        response: { ...response, getTransports: () => ["internal"] },
        getClientExtensionResults: () => ({}),
      };
    };

    Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: function Credential() {} });
    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: {
        create: async ({ publicKey }: { publicKey: PublicKeyCredentialCreationOptions }) =>
          credential(await software.softwarePasskeyRegister(encode(publicKey.challenge), publicKey.rp.id ?? "")),
        get: async ({ publicKey }: { publicKey: PublicKeyCredentialRequestOptions }) =>
          credential(
            await software.softwarePasskeyConfirm(
              encode(publicKey.challenge),
              publicKey.rpId ?? "",
              (publicKey.allowCredentials ?? []).map(({ id }) => encode(id)),
            ),
          ),
      },
    });
  });

  return {
    decline: () => {
      declineNext = true;
    },
  };
}
