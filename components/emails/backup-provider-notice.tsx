/* eslint-disable react/jsx-newline -- The link stands inside its sentence. */

import { EmailLayout, type EmailLayoutSharedProps } from "@/components/emails/base/email-layout";
import { EmailLink } from "@/components/emails/base/email-link";
import { EmailText } from "@/components/emails/base/email-text";
import {
  formatLegalNoticePreviewDate,
  LEGAL_NOTICE_PREVIEW_BASE_URL,
} from "@/components/emails/base/legal-document-notice";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import enMessages from "@/i18n/locales/en.json";

type Props = EmailLayoutSharedProps & {
  copies: string;
  greeting: string;
  listLabel: string;
  listUrl: string;
  objection: string;
  signoff: string;
  start: string;
  subject: string;
};

export default function BackupProviderNotice({
  copies,
  greeting,
  listLabel,
  listUrl,
  objection,
  signoff,
  start,
  subject,
  ...layoutProps
}: Props) {
  const [beforeList, afterList] = copies.split(listLabel);

  return (
    <EmailLayout {...layoutProps} preview={subject} title={subject}>
      <EmailText>{greeting}</EmailText>

      <EmailText>{start}</EmailText>

      <EmailText>
        {beforeList}
        <EmailLink href={listUrl}>{listLabel}</EmailLink>
        {afterList}
      </EmailText>

      <EmailText>{objection}</EmailText>

      <EmailText preLine>{signoff}</EmailText>
    </EmailLayout>
  );
}

const previewCopy = enMessages.BackupProviderNotice;
const previewDate = formatLegalNoticePreviewDate("2026-09-06T00:00:00.000Z");
const previewListUrl = `${LEGAL_NOTICE_PREVIEW_BASE_URL}/subprocessors`;

BackupProviderNotice.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  copies: previewCopy.copies.replace("{url}", previewListUrl),
  greeting: previewCopy.greeting.replace("{firstName}", "Sofia"),
  listLabel: previewListUrl,
  listUrl: previewListUrl,
  objection: previewCopy.objection.replace("{date}", previewDate),
  signoff: previewCopy.signoff,
  start: previewCopy.start.replace("{date}", previewDate),
  subject: previewCopy.subject.replace("{date}", previewDate),
} satisfies Props;
