import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import type { ReactElement } from "react";

import type { OutgoingMail } from "../mail-transport";

const resendSend = vi.hoisted(() => vi.fn());
const resendConstructor = vi.hoisted(() => vi.fn());

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: resendSend };

    constructor(apiKey: string) {
      resendConstructor(apiKey);
    }
  },
}));

import { EMAIL_SEND_TIMEOUT_MS, ResendMailTransport } from "../resend-mail.transport";

const mail: OutgoingMail = {
  from: "Example <sender@example.com>",
  to: "recipient@example.com",
  subject: "Legal update",
  react: createElement("div", null, "Legal update") as unknown as ReactElement<Record<string, unknown>>,
};

describe("ResendMailTransport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("sends exactly the mail it was given and leaves no timer behind", async () => {
    vi.useFakeTimers();
    resendSend.mockResolvedValue({ data: { id: "message-123" }, error: null });

    await expect(new ResendMailTransport("test-key").send(mail)).resolves.toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
    expect(resendConstructor).toHaveBeenCalledWith("test-key");
    expect(resendSend).toHaveBeenCalledExactlyOnceWith(mail, undefined);
  });

  it("does not require a provider message ID", async () => {
    resendSend.mockResolvedValue({ data: {}, error: null });

    await expect(new ResendMailTransport("test-key").send(mail)).resolves.toEqual({ ok: true });
  });

  it("names the address for answers only when there is one", async () => {
    resendSend.mockResolvedValue({ data: {}, error: null });

    await new ResendMailTransport("test-key").send({ ...mail, replyTo: "mia@example.com" });
    await new ResendMailTransport("test-key").send({ ...mail, replyTo: undefined });

    expect(resendSend.mock.calls[0][0]).toEqual({ ...mail, replyTo: "mia@example.com" });
    expect(resendSend.mock.calls[1][0]).not.toHaveProperty("replyTo");
  });

  it("sends the deduplication key as Resend's Idempotency-Key, so sending again does not deliver twice", async () => {
    resendSend.mockResolvedValue({ data: { id: "message-123" }, error: null });

    await new ResendMailTransport("test-key").send({ ...mail, deduplicationKey: "company-invite/abc" });

    expect(resendSend).toHaveBeenCalledExactlyOnceWith(mail, {
      headers: { "Idempotency-Key": "company-invite/abc" },
    });
  });

  it("returns the reason when the provider refuses the mail", async () => {
    const refusal = { name: "invalid_api_Key", message: "API key is invalid" };
    resendSend.mockResolvedValue({ data: null, error: refusal });

    await expect(new ResendMailTransport("test-key").send(mail)).resolves.toEqual({ ok: false, failure: refusal });
  });

  it("gives up when the provider does not answer in time", async () => {
    vi.useFakeTimers();
    resendSend.mockReturnValue(new Promise(() => {}));

    const sent = new ResendMailTransport("test-key").send(mail);
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS);

    await expect(sent).resolves.toEqual({
      ok: false,
      failure: { name: "timeout", message: `no answer within ${EMAIL_SEND_TIMEOUT_MS} ms` },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves unexpected provider exceptions", async () => {
    const failure = new TypeError("email rendering failed");
    resendSend.mockRejectedValue(failure);

    await expect(new ResendMailTransport("test-key").send(mail)).rejects.toBe(failure);
  });
});
