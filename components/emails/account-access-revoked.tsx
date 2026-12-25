import type { EmailLayoutSharedProps } from "@/components/emails/base/email-layout";

import enMessages from "@/i18n/locales/en.json";
import { NoticeEmail } from "@/components/emails/base/notice-email";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { env } from "@/env";

const FORGOT_PASSWORD_HREF = `${env.BASE_URL}/auth/forgot-password`;

type Props = EmailLayoutSharedProps & {
  greeting: string;
  body: string;
  cta: string;
  signoff: string;
  subject: string;
  title: string;
  href?: string;
};

export default function AccountAccessRevoked({ greeting, body, cta, signoff, href, ...notice }: Props) {
  return (
    <NoticeEmail
      {...notice}
      button={{ label: cta, href: href ?? FORGOT_PASSWORD_HREF }}
      note={signoff}
      paragraphs={[greeting, body]}
    />
  );
}

const t = enMessages.AccountAccessRevoked;

AccountAccessRevoked.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  greeting: t.greeting,
  body: t.body,
  cta: t.cta,
  signoff: t.signoff,
  subject: t.subject,
  title: t.title,
  href: FORGOT_PASSWORD_HREF,
} satisfies Props;
