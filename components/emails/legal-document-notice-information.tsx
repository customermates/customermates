import {
  formatLegalNoticePreviewDate,
  LEGAL_NOTICE_PREVIEW_BASE_URL,
  LegalDocumentNotice,
  type LegalDocumentNoticeProps,
} from "@/components/emails/base/legal-document-notice";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { LEGAL_DOCUMENT_VERSIONS } from "@/constants/legal-documents";
import enMessages from "@/i18n/locales/en.json";

export default function LegalDocumentNoticeInformation(props: LegalDocumentNoticeProps) {
  return <LegalDocumentNotice {...props} />;
}

const previewCopy = enMessages.LegalDocumentNotice;

LegalDocumentNoticeInformation.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  body: previewCopy.informationBody,
  deadline: formatLegalNoticePreviewDate("2026-08-20T00:00:00.000Z"),
  deadlineLabel: previewCopy.subprocessorDeadlineLabel,
  documents: (["privacy", "subprocessors"] as const).map((document) => ({
    name: previewCopy.documents[document],
    version: formatLegalNoticePreviewDate(LEGAL_DOCUMENT_VERSIONS[document]),
    liveUrl: `${LEGAL_NOTICE_PREVIEW_BASE_URL}/${document}`,
  })),
  greeting: previewCopy.greeting.replace("{firstName}", "Sofia"),
  objections: [previewCopy.subprocessorObjection],
  signoff: previewCopy.signoff,
  subject: previewCopy.informationSubject,
  title: previewCopy.informationTitle,
} satisfies LegalDocumentNoticeProps;
