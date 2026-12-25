import enMessages from "@/i18n/locales/en.json";
import { EmailButton } from "@/components/emails/base/email-button";
import { EmailLayout, type EmailLayoutSharedProps } from "@/components/emails/base/email-layout";
import { EmailSection } from "@/components/emails/base/email-section";
import { EmailText } from "@/components/emails/base/email-text";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { env } from "@/env";

type Props = EmailLayoutSharedProps & {
  greeting: string;
  body: string;
  workspaceReady: string;
  cta: string;
  href: string;
  planNote: string;
  dismiss: string;
  signoff: string;
  subject: string;
  title: string;
};

export default function TrialWelcome({
  greeting,
  body,
  workspaceReady,
  cta,
  href,
  planNote,
  dismiss,
  signoff,
  subject,
  title,
  ...layoutProps
}: Props) {
  return (
    <EmailLayout {...layoutProps} preview={subject} title={title}>
      <EmailText>{greeting}</EmailText>

      <EmailText>{body}</EmailText>

      <EmailText>{workspaceReady}</EmailText>

      <EmailSection>
        <EmailButton href={href}>{cta}</EmailButton>
      </EmailSection>

      <EmailText>{planNote}</EmailText>

      <EmailText>{dismiss}</EmailText>

      <EmailText preLine>{signoff}</EmailText>
    </EmailLayout>
  );
}

const t = enMessages.TrialWelcome;
const previewFirstName = "Sofia";

TrialWelcome.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  greeting: t.greeting.replace("{firstName}", previewFirstName),
  body: t.body,
  workspaceReady: t.workspaceReady,
  cta: t.cta,
  href: `${env.BASE_URL}/en/w/bergmann/dashboard`,
  planNote: t.planNote,
  dismiss: t.dismiss,
  signoff: t.signoff,
  subject: t.subject,
  title: t.title,
} satisfies Props;
