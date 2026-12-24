import { EmailButton } from "@/components/emails/base/email-button";
import { EmailLayout, type EmailLayoutSharedProps } from "@/components/emails/base/email-layout";
import { EmailLink } from "@/components/emails/base/email-link";
import { EmailSection } from "@/components/emails/base/email-section";
import { EmailText } from "@/components/emails/base/email-text";

type Props = EmailLayoutSharedProps & {
  subject: string;
  title: string;
  paragraphs: string[];
  button: { label: string; href: string };
  note?: string;
  linkIntro?: string;
  signoff?: string;
};

export function NoticeEmail({ subject, title, paragraphs, button, note, linkIntro, signoff, ...layoutProps }: Props) {
  return (
    <EmailLayout {...layoutProps} preview={subject} title={title}>
      {paragraphs.map((paragraph) => (
        <EmailText key={paragraph}>{paragraph}</EmailText>
      ))}

      <EmailSection>
        <EmailButton href={button.href}>{button.label}</EmailButton>
      </EmailSection>

      {note ? <EmailText muted>{note}</EmailText> : null}

      {linkIntro ? (
        <EmailText muted>
          {linkIntro}

          <EmailLink href={button.href}>{button.href}</EmailLink>
        </EmailText>
      ) : null}

      {signoff ? <EmailText preLine>{signoff}</EmailText> : null}
    </EmailLayout>
  );
}
