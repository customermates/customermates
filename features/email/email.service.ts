import type React from "react";

import * as ErrorReporter from "@/core/observability/server";
import { Resend } from "resend";

import { env } from "@/env";

type SendArgs = {
  to: string;
  subject: string;
  react: React.ReactElement<Record<string, unknown>>;
  from?: string;
  replyTo?: string;
  deduplicationKey?: string;
  kind?: string;
  subjectCarriesCode?: boolean;
};

type SendFailure = { name: string; message: string };

const SENDER_NAME_MAX_CHARS = 120;

export const SENDER_NOT_CONFIGURED_MESSAGE =
  "RESEND_OPERATOR_EMAIL is not configured, so no email can be sent. Set it in .env (formerly RESEND_FROM_EMAIL).";

let senderNotConfiguredReported = false;

function defaultSender(): string {
  return `Customermates <${env.RESEND_OPERATOR_EMAIL}>`;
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

export const EMAIL_SEND_TIMEOUT_MS = 10_000;

function log(message: string, details: Record<string, unknown>) {
  console.log(`[EmailService] ${message}`, details);
}

function describedEmail(args: SendArgs): Record<string, unknown> {
  const recipientDomain = args.to.split("@").at(-1);
  if (args.subjectCarriesCode) return { kind: args.kind ?? "email", recipientDomain };
  return { ...(args.kind ? { kind: args.kind } : {}), subject: args.subject, recipientDomain };
}

export class EmailService {
  isConfigured(): boolean {
    return env.NODE_ENV !== "production" || Boolean(env.RESEND_API_KEY);
  }

  logUnsentConfirmationCode(args: { to: string; code: string; minutes: number }): void {
    log(`No RESEND_API_KEY is set, so no email goes out. Confirmation code for ${args.to}: ${args.code}`, {
      validForMinutes: args.minutes,
    });
  }

  async send(args: SendArgs): Promise<boolean> {
    if (env.NODE_ENV !== "production") {
      log("EMAIL (local only)", {
        from: args.from ?? defaultSender(),
        to: args.to,
        subject: args.subject,
        ...(args.replyTo ? { replyTo: args.replyTo } : {}),
        props: args.react.props,
      });

      return true;
    }

    if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");

    if (!env.RESEND_OPERATOR_EMAIL) {
      log("Email not sent", { ...describedEmail(args), reason: SENDER_NOT_CONFIGURED_MESSAGE });
      if (!senderNotConfiguredReported) {
        senderNotConfiguredReported = true;
        ErrorReporter.captureException(new Error(SENDER_NOT_CONFIGURED_MESSAGE));
      }
      return false;
    }

    const resend = new Resend(env.RESEND_API_KEY);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<{ error: SendFailure }>((resolve) => {
      timer = setTimeout(
        () => resolve({ error: { name: "timeout", message: `no answer within ${EMAIL_SEND_TIMEOUT_MS} ms` } }),
        EMAIL_SEND_TIMEOUT_MS,
      );
    });

    const { error } = await Promise.race([
      resend.emails.send(
        {
          from: args.from ?? defaultSender(),
          to: args.to,
          subject: args.subject,
          react: args.react,
          ...(args.replyTo ? { replyTo: args.replyTo } : {}),
        },
        args.deduplicationKey ? { headers: { "Idempotency-Key": args.deduplicationKey } } : undefined,
      ),
      timedOut,
    ]).finally(() => clearTimeout(timer));

    if (error) {
      const described = describedEmail(args);
      log("Email not sent", { ...described, reason: `${error.name}: ${error.message}` });
      ErrorReporter.captureException(new Error(`Resend rejected an email: ${error.name}`), { extra: described });
      return false;
    }

    return true;
  }
}
