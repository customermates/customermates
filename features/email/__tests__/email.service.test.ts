import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import type { ReactElement } from "react";

import type { MailTransport, MailTransportResult, OutgoingMail } from "../mail-transport";

const mockEnv = vi.hoisted(() => ({ APP_MODE: "cloud" as "cloud" | "demo", RESEND_OPERATOR_EMAIL: "" }));
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/core/observability/server", () => ({ captureException }));

import { SUPPORT_EMAIL } from "@/core/config/brand";
import { EmailService, senderNamed, SENDER_NOT_CONFIGURED_MESSAGE } from "../email.service";

const email: Parameters<EmailService["send"]>[0] = {
  to: "recipient@example.com",
  subject: "Legal update",
  react: createElement("div", null, "Legal update") as unknown as ReactElement<Record<string, unknown>>,
};

function transportThatAnswers(result: MailTransportResult = { ok: true }, kind: MailTransport["kind"] = "resend") {
  const send = vi.fn((_mail: OutgoingMail) => Promise.resolve(result));
  return { kind, send };
}

describe("EmailService", () => {
  let consoleLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.APP_MODE = "cloud";
    mockEnv.RESEND_OPERATOR_EMAIL = SUPPORT_EMAIL;
    consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => consoleLog.mockRestore());

  it("writes an unsent confirmation code with its address to the app log for the operator", () => {
    new EmailService(null).logUnsentConfirmationCode({ to: "max@example.com", code: "482913", minutes: 15 });

    expect(consoleLog).toHaveBeenCalledExactlyOnceWith(
      "[EmailService] No RESEND_API_KEY is set, so no email goes out. Confirmation code for max@example.com: 482913",
      { validForMinutes: 15 },
    );
  });

  it("hands the mail to the transport with our own sender", async () => {
    const transport = transportThatAnswers();

    await expect(new EmailService(transport).send(email)).resolves.toBe(true);
    expect(transport.send).toHaveBeenCalledExactlyOnceWith({
      ...email,
      from: `Customermates <${SUPPORT_EMAIL}>`,
      replyTo: undefined,
      deduplicationKey: undefined,
    });
    expect(consoleLog).not.toHaveBeenCalled();
  });

  it("passes on a sender of its own, the address for answers and the key against a second delivery", async () => {
    const transport = transportThatAnswers();
    const more = {
      from: senderNamed("Mia Wagner"),
      replyTo: "mia@example.com",
      deduplicationKey: "company-invite/abc",
    };

    await expect(new EmailService(transport).send({ ...email, ...more })).resolves.toBe(true);
    expect(transport.send).toHaveBeenCalledExactlyOnceWith({ ...email, ...more });
    expect(more.from).toBe(`"Mia Wagner" <${SUPPORT_EMAIL}>`);
  });

  it("returns false and logs the reason when the mail is refused", async () => {
    const transport = transportThatAnswers({
      ok: false,
      failure: { name: "invalid_api_Key", message: "API key is invalid" },
    });

    await expect(new EmailService(transport).send(email)).resolves.toBe(false);
    expect(consoleLog).toHaveBeenCalledExactlyOnceWith("[EmailService] Email not sent", {
      subject: "Legal update",
      recipientDomain: "example.com",
      reason: "invalid_api_Key: API key is invalid",
    });
    expect(captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "Resend rejected an email: invalid_api_Key" }),
      { extra: { subject: "Legal update", recipientDomain: "example.com" } },
    );
  });

  it("logs the kind and the recipient domain, never the subject, when a mail with a private subject is refused", async () => {
    const transport = transportThatAnswers({
      ok: false,
      failure: { name: "validation_error", message: "Invalid sender" },
    });

    const sent = await new EmailService(transport).send({
      ...email,
      subject: "402179 is your Customermates confirmation code",
      kind: "verification-code",
      subjectIsPrivate: true,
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
  });

  it("sends nothing from the demo, even with a mail key", async () => {
    const transport = transportThatAnswers();
    mockEnv.APP_MODE = "demo";

    await expect(new EmailService(transport).send(email)).resolves.toBe(false);

    expect(transport.send).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
    expect(consoleLog).toHaveBeenCalledExactlyOnceWith("[EmailService] Email not sent", {
      subject: "Legal update",
      recipientDomain: "example.com",
      reason: "demo mode",
    });
  });

  it("fails no request of the demo when it has no mail key", async () => {
    mockEnv.APP_MODE = "demo";

    await expect(new EmailService(null).send(email)).resolves.toBe(false);
  });

  it("does not call the provider without a sender address, reports the missing variable once and fails the send", async () => {
    const transport = transportThatAnswers();
    mockEnv.RESEND_OPERATOR_EMAIL = "";

    await expect(new EmailService(transport).send(email)).resolves.toBe(false);
    await expect(new EmailService(transport).send(email)).resolves.toBe(false);

    expect(transport.send).not.toHaveBeenCalled();
    expect(SENDER_NOT_CONFIGURED_MESSAGE).toContain("RESEND_OPERATOR_EMAIL");
    expect(captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: SENDER_NOT_CONFIGURED_MESSAGE }),
    );
    expect(consoleLog).toHaveBeenCalledWith("[EmailService] Email not sent", {
      subject: "Legal update",
      recipientDomain: "example.com",
      reason: SENDER_NOT_CONFIGURED_MESSAGE,
    });
  });

  it("only writes mails to the log without a sender address", async () => {
    const transport = transportThatAnswers({ ok: true }, "log");
    mockEnv.RESEND_OPERATOR_EMAIL = "";

    await expect(new EmailService(transport).send(email)).resolves.toBe(true);
    expect(transport.send).toHaveBeenCalledOnce();
  });

  it("fails closed when no transport is configured", async () => {
    await expect(new EmailService(null).send(email)).rejects.toThrow("RESEND_API_KEY is not configured");
  });

  it("says whether a mail provider is configured, so callers that can do without mail need not try", () => {
    expect(new EmailService(transportThatAnswers()).isConfigured()).toBe(true);
    expect(new EmailService(null).isConfigured()).toBe(false);
  });

  it("preserves unexpected exceptions of the transport", async () => {
    const failure = new TypeError("email rendering failed");
    const transport = { kind: "resend" as const, send: () => Promise.reject(failure) };

    await expect(new EmailService(transport).send(email)).rejects.toBe(failure);
  });
});
