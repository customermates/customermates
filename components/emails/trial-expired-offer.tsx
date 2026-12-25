import type { EmailLayoutSharedProps } from "@/components/emails/base/email-layout";

import enMessages from "@/i18n/locales/en.json";
import { NoticeEmail } from "@/components/emails/base/notice-email";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { env } from "@/env";

const CONTACT_HREF = `${env.BASE_URL}/contact`;

type Props = EmailLayoutSharedProps & {
  greeting: string;
  body: string;
  cta: string;
  scheduleFallback: string;
  signoff: string;
  subject: string;
  title: string;
  href?: string;
};

export default function TrialExpiredOffer({ greeting, body, cta, scheduleFallback, href, ...notice }: Props) {
  return (
    <NoticeEmail
      {...notice}
      button={{ label: cta, href: href ?? CONTACT_HREF }}
      linkIntro={scheduleFallback}
      paragraphs={[greeting, body]}
    />
  );
}

const t = enMessages.TrialExpiredOffer;
const previewFirstName = "Sofia";

TrialExpiredOffer.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  greeting: t.greeting.replace("{firstName}", previewFirstName),
  body: t.body,
  cta: t.cta,
  scheduleFallback: t.scheduleFallback,
  signoff: t.signoff,
  subject: t.subject,
  title: t.title,
  href: CONTACT_HREF,
} satisfies Props;
