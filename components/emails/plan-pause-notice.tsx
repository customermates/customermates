import type { EmailLayoutSharedProps } from "@/components/emails/base/email-layout";

import enMessages from "@/i18n/locales/en.json";
import { NoticeEmail } from "@/components/emails/base/notice-email";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { env } from "@/env";

const SIGN_IN_HREF = `${env.BASE_URL}/auth/signin`;

type Props = EmailLayoutSharedProps & {
  greeting: string;
  body: string;
  kept: string;
  cta: string;
  scheduleFallback: string;
  signoff: string;
  subject: string;
  title: string;
  href?: string;
};

export default function PlanPauseNotice({ greeting, body, kept, cta, scheduleFallback, href, ...notice }: Props) {
  return (
    <NoticeEmail
      {...notice}
      button={{ label: cta, href: href ?? SIGN_IN_HREF }}
      linkIntro={scheduleFallback}
      paragraphs={[greeting, body, kept]}
    />
  );
}

const t = enMessages.PlanPauseNotice;
const previewFirstName = "Sofia";

PlanPauseNotice.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  greeting: t.greeting.replace("{firstName}", previewFirstName),
  body: t.bodyNamed.replace("{workspace}", "Northwind Studio").replace("{owner}", "Alex Morgan"),
  kept: t.kept,
  cta: t.cta,
  scheduleFallback: t.scheduleFallback,
  signoff: t.signoff,
  subject: t.subjectNamed.replace("{workspace}", "Northwind Studio"),
  title: t.title,
  href: SIGN_IN_HREF,
} satisfies Props;
