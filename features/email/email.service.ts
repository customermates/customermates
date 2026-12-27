import type { MailTransport, OutgoingMail } from "./mail-transport";

import { BRAND_NAME } from "@/core/config/brand";
import * as ErrorReporter from "@/core/observability/server";
import { env } from "@/env";

type SendArgs = Omit<OutgoingMail, "from"> & {
  from?: string;
  kind?: string;
  subjectIsPrivate?: boolean;
};

const SENDER_NAME_MAX_CHARS = 120;

export const SENDER_NOT_CONFIGURED_MESSAGE =
  "RESEND_OPERATOR_EMAIL is not configured, so no email can be sent. Set it in .env (formerly RESEND_FROM_EMAIL).";

let senderNotConfiguredReported = false;

function defaultSender(): string {
  return `${BRAND_NAME} <${env.RESEND_OPERATOR_EMAIL}>`;
}

export function senderNamed(displayName: string): string {
  const name = displayName
    .replace(/[\p{Cc}"\\<>]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, SENDER_NAME_MAX_CHARS)
    .trim();

  return name ? `"${name}" <${env.RESEND_OPERATOR_EMAIL}>` : defaultSender();
}

export function logMail(message: string, details: Record<string, unknown>): void {
  console.log(`[EmailService] ${message}`, details);
}

function describedEmail(args: SendArgs): Record<string, unknown> {
  const recipientDomain = args.to.split("@").at(-1);
  if (args.subjectIsPrivate) return { kind: args.kind ?? "email", recipientDomain };
  return { ...(args.kind ? { kind: args.kind } : {}), subject: args.subject, recipientDomain };
}

export class EmailService {
  constructor(private readonly transport: MailTransport | null) {}

  isConfigured(): boolean {
    return this.transport !== null;
  }

  logUnsentConfirmationCode(args: { to: string; code: string; minutes: number }): void {
    logMail(`No RESEND_API_KEY is set, so no email goes out. Confirmation code for ${args.to}: ${args.code}`, {
      validForMinutes: args.minutes,
    });
  }

  async send(args: SendArgs): Promise<boolean> {
    if (env.APP_MODE === "demo" && this.transport?.kind !== "log") {
      logMail("Email not sent", { ...describedEmail(args), reason: "demo mode" });
      return false;
    }

    if (!this.transport) throw new Error("RESEND_API_KEY is not configured");

    if (this.transport.kind !== "log" && !env.RESEND_OPERATOR_EMAIL) {
      logMail("Email not sent", { ...describedEmail(args), reason: SENDER_NOT_CONFIGURED_MESSAGE });
      if (!senderNotConfiguredReported) {
        senderNotConfiguredReported = true;
        ErrorReporter.captureException(new Error(SENDER_NOT_CONFIGURED_MESSAGE));
      }
      return false;
    }

    const result = await this.transport.send({
      from: args.from ?? defaultSender(),
      to: args.to,
      subject: args.subject,
      react: args.react,
      replyTo: args.replyTo,
      deduplicationKey: args.deduplicationKey,
    });
    if (result.ok) return true;

    const described = describedEmail(args);
    logMail("Email not sent", { ...described, reason: `${result.failure.name}: ${result.failure.message}` });
    ErrorReporter.captureException(new Error(`Resend rejected an email: ${result.failure.name}`), { extra: described });
    return false;
  }
}
