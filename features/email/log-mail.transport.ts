import { MailTransport, type MailTransportResult, type OutgoingMail } from "./mail-transport";

export class LogMailTransport extends MailTransport {
  readonly kind = "log" as const;

  constructor(private readonly write: (message: string, details: Record<string, unknown>) => void) {
    super();
  }

  send(mail: OutgoingMail): Promise<MailTransportResult> {
    this.write("EMAIL (local only)", {
      from: mail.from,
      to: mail.to,
      subject: mail.subject,
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      props: mail.react.props,
    });
    return Promise.resolve({ ok: true });
  }
}
