import { Resend } from "resend";

import { MailTransport, type MailFailure, type MailTransportResult, type OutgoingMail } from "./mail-transport";

export const EMAIL_SEND_TIMEOUT_MS = 10_000;

export class ResendMailTransport extends MailTransport {
  readonly kind = "resend" as const;

  constructor(private readonly apiKey: string) {
    super();
  }

  async send(mail: OutgoingMail): Promise<MailTransportResult> {
    const resend = new Resend(this.apiKey);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<{ error: MailFailure }>((resolve) => {
      timer = setTimeout(
        () => resolve({ error: { name: "timeout", message: `no answer within ${EMAIL_SEND_TIMEOUT_MS} ms` } }),
        EMAIL_SEND_TIMEOUT_MS,
      );
    });

    const { error } = await Promise.race([
      resend.emails.send(
        {
          from: mail.from,
          to: mail.to,
          subject: mail.subject,
          react: mail.react,
          ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
        },
        mail.deduplicationKey ? { headers: { "Idempotency-Key": mail.deduplicationKey } } : undefined,
      ),
      timedOut,
    ]).finally(() => clearTimeout(timer));

    return error ? { ok: false, failure: error } : { ok: true };
  }
}
