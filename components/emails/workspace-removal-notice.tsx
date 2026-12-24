import type { EmailLayoutSharedProps } from "@/components/emails/base/email-layout";

import enMessages from "@/i18n/locales/en.json";
import { NoticeEmail } from "@/components/emails/base/notice-email";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { env } from "@/env";

const SIGN_IN_HREF = `${env.BASE_URL}/auth/signin`;

type Props = EmailLayoutSharedProps & {
  greeting: string;
  body: string;
  otherWorkspaces: string;
  cta: string;
  rejoin: string;
  subject: string;
  title: string;
  href?: string;
};

export default function WorkspaceRemovalNotice({
  greeting,
  body,
  otherWorkspaces,
  cta,
  rejoin,
  href,
  ...notice
}: Props) {
  return (
    <NoticeEmail
      {...notice}
      button={{ label: cta, href: href ?? SIGN_IN_HREF }}
      note={rejoin}
      paragraphs={[greeting, body, otherWorkspaces]}
    />
  );
}

const t = enMessages.WorkspaceRemovalNotice;
const previewFirstName = "Sofia";
const previewWorkspace = "Hoffmann Consulting";

WorkspaceRemovalNotice.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  greeting: t.greeting.replace("{firstName}", previewFirstName),
  body: t.body.replace("{workspace}", previewWorkspace),
  otherWorkspaces: t.otherWorkspaces,
  cta: t.cta,
  rejoin: t.rejoin.replace("{workspace}", previewWorkspace),
  subject: t.subject.replace("{workspace}", previewWorkspace),
  title: t.title,
  href: SIGN_IN_HREF,
} satisfies Props;
