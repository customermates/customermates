import type { ReactElement } from "react";

export type OutgoingMail = {
  from: string;
  to: string;
  subject: string;
  react: ReactElement<Record<string, unknown>>;
  replyTo?: string;
  deduplicationKey?: string;
};

export type MailFailure = { name: string; message: string };

export type MailTransportResult = { ok: true } | { ok: false; failure: MailFailure };

export abstract class MailTransport {
  abstract readonly kind: "log" | "resend";
  abstract send(mail: OutgoingMail): Promise<MailTransportResult>;
}
