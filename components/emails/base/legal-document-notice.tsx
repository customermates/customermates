/* eslint-disable react/jsx-newline -- Legal prose deliberately mixes text and links. */

import { Section, Text } from "@react-email/components";

import { EmailLayout, type EmailLayoutSharedProps } from "@/components/emails/base/email-layout";
import { EmailLink } from "@/components/emails/base/email-link";
import { EmailText } from "@/components/emails/base/email-text";
import { DEFAULT_LOCALE, formattingTagFor } from "@/i18n/locale-registry";

type DocumentLink = {
  name: string;
  version: string;
  liveUrl: string;
};

export type LegalDocumentNoticeProps = EmailLayoutSharedProps & {
  body: string;
  deadline: string | null;
  deadlineLabel: string;
  documents: DocumentLink[];
  greeting: string;
  objections: string[];
  signoff: string;
  subject: string;
  title: string;
};

export function LegalDocumentNotice({
  body,
  deadline,
  deadlineLabel,
  documents,
  greeting,
  objections,
  signoff,
  subject,
  title,
  ...layoutProps
}: LegalDocumentNoticeProps) {
  return (
    <EmailLayout {...layoutProps} preview={subject} title={title}>
      <EmailText>{greeting}</EmailText>

      <EmailText>{body}</EmailText>

      {deadline ? (
        <EmailText className="font-semibold">
          {deadlineLabel}: {deadline}
        </EmailText>
      ) : null}

      {objections.map((objection) => (
        <EmailText key={objection}>{objection}</EmailText>
      ))}

      <Section className="my-6">
        {documents.map((document) => (
          <Text key={document.name} className="my-3 text-base leading-6 text-default-900">
            <EmailLink className="font-semibold" href={document.liveUrl}>
              {document.name}
            </EmailLink>

            {" · "}

            {document.version}
          </Text>
        ))}
      </Section>

      <EmailText className="whitespace-pre-line">{signoff}</EmailText>
    </EmailLayout>
  );
}

export const LEGAL_NOTICE_PREVIEW_BASE_URL = "https://preview.example.test";

export function formatLegalNoticePreviewDate(isoDate: string): string {
  return new Intl.DateTimeFormat(formattingTagFor(DEFAULT_LOCALE), {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(isoDate));
}
