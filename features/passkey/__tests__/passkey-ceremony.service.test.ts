import type { PasskeyPurpose, StoredPasskey } from "../passkey.repo";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createSoftwarePasskey } from "@/tests/helpers/software-passkey";

import { PasskeyCeremonyService } from "../passkey-ceremony.service";

const ORIGIN = "http://localhost:4000";
const LOGIN = { authUserId: "login-of-ada", email: "ada@example.com" };

const service = new PasskeyCeremonyService(ORIGIN);
const logged = vi.spyOn(console, "info");

function log() {
  return logged.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

function unverified(purpose: PasskeyPurpose, reason: string) {
  return { level: "info", kind: "passkey-unverified", at: expect.any(String), purpose, reason };
}

async function registeredDevice() {
  const passkey = createSoftwarePasskey({ origin: ORIGIN });
  const options = await service.registrationOptions(LOGIN, []);
  const registered = await service.registered(passkey.register(options), options.challenge);
  if (!registered) throw new Error("The device was not registered");
  const stored: StoredPasskey = {
    ...registered,
    id: "passkey-of-ada",
    name: "Phone",
    createdAt: new Date(),
    lastUsedAt: null,
  };
  return { passkey, stored };
}

beforeEach(() => logged.mockReset().mockImplementation(() => undefined));

describe("the log of a device's answer the server cannot verify", () => {
  it("stays empty while every answer is right", async () => {
    const { passkey, stored } = await registeredDevice();
    const options = await service.confirmationOptions([stored]);

    expect(await service.confirmedCounter(passkey.confirm(options), options.challenge, stored)).toBe(1);
    expect(log()).toEqual([]);
  });

  it("names why a confirmation failed, and nothing about the person, the device or its answer", async () => {
    const { passkey, stored } = await registeredDevice();
    const { device } = passkey;
    const options = await service.confirmationOptions([stored]);
    const check = (response = passkey.confirm(options), known = stored) =>
      service.confirmedCounter(response, options.challenge, known);

    expect(await check(passkey.confirm({ ...options, challenge: "b3RoZXI" }))).toBeNull();
    device.origin = "http://localhost:4999";
    expect(await check()).toBeNull();
    device.origin = ORIGIN;
    expect(await check(passkey.confirm({ ...options, rpId: "elsewhere.example" }))).toBeNull();
    device.userVerified = false;
    expect(await check()).toBeNull();
    device.userVerified = true;
    expect(await check(passkey.confirm(options), { ...stored, counter: 100 })).toBeNull();
    const { stored: other } = await registeredDevice();
    expect(await check(passkey.confirm(options), { ...stored, publicKey: other.publicKey })).toBeNull();
    const answer = passkey.confirm(options);
    expect(await check({ ...answer, response: { ...answer.response, clientDataJSON: "bm90IGpzb24" } })).toBeNull();

    expect(log()).toEqual(
      ["challenge", "address", "domain", "person", "counter", "signature", "other"].map((reason) =>
        unverified("confirmation", reason),
      ),
    );
    const lines = JSON.stringify(logged.mock.calls);
    for (const detail of [passkey.id, options.challenge, "b3RoZXI", "localhost", "elsewhere", "Phone", "ada"])
      expect(lines).not.toContain(detail);
  });

  it("names why a passkey could not be added", async () => {
    const passkey = createSoftwarePasskey({ origin: ORIGIN });
    const options = await service.registrationOptions(LOGIN, []);
    const add = (response = passkey.register(options)) => service.registered(response, options.challenge);

    expect(await add(passkey.register({ ...options, challenge: "b3RoZXI" }))).toBeNull();
    passkey.device.origin = "http://localhost:4999";
    expect(await add()).toBeNull();
    passkey.device.origin = ORIGIN;
    passkey.device.userVerified = false;
    expect(await add()).toBeNull();
    const { clientDataJSON } = passkey.confirm(await service.confirmationOptions([])).response;
    const mixed = passkey.register(options);
    expect(await add({ ...mixed, response: { ...mixed.response, clientDataJSON } })).toBeNull();

    expect(log()).toEqual(
      ["challenge", "address", "person", "purpose"].map((reason) => unverified("registration", reason)),
    );
  });
});
