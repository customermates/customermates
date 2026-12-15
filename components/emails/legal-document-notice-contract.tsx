import {
  formatLegalNoticePreviewDate,
  LEGAL_NOTICE_PREVIEW_BASE_URL,
  LegalDocumentNotice,
  type LegalDocumentNoticeProps,
} from "@/components/emails/base/legal-document-notice";
import { PREVIEW_EMAIL_LAYOUT_PROPS } from "@/components/emails/preview-layout-props";
import { LEGAL_DOCUMENT_VERSIONS } from "@/constants/legal-documents";
import enMessages from "@/i18n/locales/en.json";

export default function LegalDocumentNoticeContract(props: LegalDocumentNoticeProps) {
  return <LegalDocumentNotice {...props} />;
}

const previewCopy = enMessages.LegalDocumentNotice;
const previewSupplierDeadline = formatLegalNoticePreviewDate("2026-08-20T00:00:00.000Z");

LegalDocumentNoticeContract.PreviewProps = {
  ...PREVIEW_EMAIL_LAYOUT_PROPS,
  body: previewCopy.contractBody,
  deadline: formatLegalNoticePreviewDate("2026-08-24T00:00:00.000Z"),
  deadlineLabel: previewCopy.contractDeadlineLabel,
  documents: (["terms", "dpa", "privacy", "subprocessors"] as const).map((document) => ({
    name: previewCopy.documents[document],
    version: formatLegalNoticePreviewDate(LEGAL_DOCUMENT_VERSIONS[document]),
    liveUrl: `${LEGAL_NOTICE_PREVIEW_BASE_URL}/${document}`,
  })),
  greeting: previewCopy.greeting.replace("{firstName}", "Sofia"),
  objections: [
    previewCopy.contractObjection,
    previewCopy.subprocessorObjectionWithDeadline.replace("{deadline}", previewSupplierDeadline),
  ],
  signoff: previewCopy.signoff,
  subject: previewCopy.contractSubject,
  title: previewCopy.contractTitle,
} satisfies LegalDocumentNoticeProps;
