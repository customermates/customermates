import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import type { ReactElement } from "react";

const mockEnv = vi.hoisted(() => ({
  NODE_ENV: "production" as "production" | "test",
  RESEND_API_KEY: "test-key" as string | undefined,
  RESEND_OPERATOR_EMAIL: "mail@customermates.com",
}));
const resendSend = vi.hoisted(() => vi.fn());
const resendConstructor = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/observability/server", () => ({ captureException }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: resendSend };

    constructor(apiKey: string) {
      resendConstructor(apiKey);
    }
  },
}));

import { EMAIL_SEND_TIMEOUT_MS, EmailService, SENDER_NOT_CONFIGURED_MESSAGE } from "../email.service";

const email: Parameters<EmailService["send"]>[0] = {
  to: "recipient@example.com",
  subject: "Legal update",
  react: createElement("div", null, "Legal update") as unknown as ReactElement<Record<string, unknown>>,
};

describe("EmailService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    mockEnv.NODE_ENV = "production";
    mockEnv.RESEND_API_KEY = "test-key";
    mockEnv.RESEND_OPERATOR_EMAIL = "mail@customermates.com";
  });

  it("writes an unsent confirmation code with its address to the app log for the operator", () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});

    new EmailService().logUnsentConfirmationCode({ to: "max@example.com", code: "482913", minutes: 15 });

    expect(consoleLog).toHaveBeenCalledExactlyOnceWith(
      "[EmailService] No RESEND_API_KEY is set, so no email goes out. Confirmation code for max@example.com: 482913",
      { validForMinutes: 15 },
    );
    expect(resendSend).not.toHaveBeenCalled();
    consoleLog.mockRestore();
  });

  it("logs the kind and the recipient domain, never the subject, when a mail whose subject carries a code is rejected", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    resendSend.mockResolvedValue({ data: null, error: { name: "validation_error", message: "Invalid sender" } });

    const sent = await new EmailService().send({
      ...email,
      subject: "402179 is your Customermates confirmation code",
      kind: "verification-code",
      subjectCarriesCode: true,
    });

    expect(sent).toBe(false);
    expect(consoleLog).toHaveBeenCalledExactlyOnceWith("[EmailService] Email not sent", {
      kind: "verification-code",
      recipientDomain: "example.com",
      reason: "validation_error: Invalid sender",
    });
    expect(captureException).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
      extra: { kind: "verification-code", recipientDomain: "example.com" },
    });
    expect(JSON.stringify([consoleLog.mock.calls, captureException.mock.calls])).not.toContain("402179");
    consoleLog.mockRestore();
  });

  it("does not call the provider without a sender address, reports the missing variable once and fails the send", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    mockEnv.RESEND_OPERATOR_EMAIL = "";

    await expect(new EmailService().send(email)).resolves.toBe(false);
    await expect(new EmailService().send(email)).resolves.toBe(false);

    expect(resendSend).not.toHaveBeenCalled();
    expect(SENDER_NOT_CONFIGURED_MESSAGE).toContain("RESEND_OPERATOR_EMAIL");
    expect(captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: SENDER_NOT_CONFIGURED_MESSAGE }),
    );
    expect(consoleLog).toHaveBeenCalledWith("[EmailService] Email not sent", {
      subject: "Legal update",
      recipientDomain: "example.com",
      reason: SENDER_NOT_CONFIGURED_MESSAGE,
    });
    consoleLog.mockRestore();
  });

  it("returns true when the provider accepts the email without exposing provider metadata", async () => {
    vi.useFakeTimers();
    resendSend.mockResolvedValue({ data: { id: "message-123" }, error: null });

    await expect(new EmailService().send(email)).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(resendConstructor).toHaveBeenCalledWith("test-key");
    expect(resendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Customermates <mail@customermates.com>",
        react: email.react,
        subject: email.subject,
        to: email.to,
      }),
      undefined,
    );
  });

  it("sends the deduplication key as Resend's Idempotency-Key, so sending again does not deliver twice", async () => {
    resendSend.mockResolvedValue({ data: { id: "message-123" }, error: null });

    await expect(new EmailService().send({ ...email, deduplicationKey: "company-invite/abc" })).resolves.toBe(true);
    expect(resendSend).toHaveBeenCalledWith(expect.objectContaining({ to: email.to }), {
      headers: { "Idempotency-Key": "company-invite/abc" },
    });
  });

  it("returns false and logs the reason when the provider rejects the email", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    resendSend.mockResolvedValue({
      data: null,
      error: { name: "invalid_api_Key", message: "API key is invalid" },
    });

    await expect(new EmailService().send(email)).resolves.toBe(false);
    expect(consoleLog).toHaveBeenCalledExactlyOnceWith("[EmailService] Email not sent", {
      subject: "Legal update",
      recipientDomain: "example.com",
      reason: "invalid_api_Key: API key is invalid",
    });
    consoleLog.mockRestore();
  });

  it("gives up and logs when the provider does not answer in time", async () => {
    vi.useFakeTimers();
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    resendSend.mockReturnValue(new Promise(() => {}));

    const sent = new EmailService().send(email);
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_TIMEOUT_MS);

    await expect(sent).resolves.toBe(false);
    expect(consoleLog).toHaveBeenCalledExactlyOnceWith("[EmailService] Email not sent", {
      subject: "Legal update",
      recipientDomain: "example.com",
      reason: `timeout: no answer within ${EMAIL_SEND_TIMEOUT_MS} ms`,
    });
    expect(vi.getTimerCount()).toBe(0);
    consoleLog.mockRestore();
  });

  it("does not require a provider message ID", async () => {
    resendSend.mockResolvedValue({ data: {}, error: null });

    await expect(new EmailService().send(email)).resolves.toBe(true);
  });

  it("returns simulated acceptance locally without calling Resend", async () => {
    mockEnv.NODE_ENV = "test";
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await expect(new EmailService().send(email)).resolves.toBe(true);
    expect(resendSend).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("fails closed in production when the Resend API key is absent", async () => {
    mockEnv.RESEND_API_KEY = undefined;

    await expect(new EmailService().send(email)).rejects.toThrow("RESEND_API_KEY is not configured");
    expect(resendSend).not.toHaveBeenCalled();
  });

  it("says whether a mail provider is configured, so callers that can do without mail need not try", () => {
    expect(new EmailService().isConfigured()).toBe(true);

    mockEnv.RESEND_API_KEY = undefined;
    expect(new EmailService().isConfigured()).toBe(false);

    mockEnv.RESEND_API_KEY = "";
    expect(new EmailService().isConfigured()).toBe(false);

    mockEnv.NODE_ENV = "test";
    expect(new EmailService().isConfigured()).toBe(true);
  });

  it("preserves unexpected provider exceptions", async () => {
    const failure = new TypeError("email rendering failed");
    resendSend.mockRejectedValue(failure);

    await expect(new EmailService().send(email)).rejects.toBe(failure);
  });
});
