export const LEGAL_DOCUMENT_VERSIONS = {
  dpa: "2026-10-16",
  privacy: "2026-12-16",
  subprocessors: "2026-11-01",
  terms: "2026-09-01",
} as const;

export const AD_ATTRIBUTION_NOTICE_VERSION = "2026-12-16";

export const SIGNUP_SOURCE_NOTICE_VERSION: string | null = "2026-11-09";

export const SUPPLIER_SUBPROCESSOR_OBJECTION_DEADLINE: string | null = null;

export type SubscriptionMoveRoute = "managed" | "plain";
export type SubscriptionMove = { route: SubscriptionMoveRoute; termsVersion: string };

export const SUBSCRIPTION_MOVE_PROCESSOR: Record<SubscriptionMoveRoute, string> = {
  managed: "Sold through Link, LLC",
  plain: "Stripe",
};

export const SUBSCRIPTION_MOVE: SubscriptionMove | null = null;

export const BACKUP_PROVIDER_NOTICE_VERSION: string | null = null;
export const BACKUP_PROVIDER_NOTICE_DAYS = 30;

export type LegalDocument = keyof typeof LEGAL_DOCUMENT_VERSIONS;
export type LegalDocumentVersions = Record<LegalDocument, string>;

export const CONTRACT_LEGAL_DOCUMENTS = ["terms", "dpa"] as const satisfies readonly LegalDocument[];
export const INFORMATION_LEGAL_DOCUMENTS = ["privacy", "subprocessors"] as const satisfies readonly LegalDocument[];
export const ALL_LEGAL_DOCUMENTS = [...CONTRACT_LEGAL_DOCUMENTS, ...INFORMATION_LEGAL_DOCUMENTS] as const;

export function currentLegalDocumentVersions(): LegalDocumentVersions {
  return { ...LEGAL_DOCUMENT_VERSIONS };
}

export function hasCurrentLegalDocumentVersions(
  versions: Partial<LegalDocumentVersions> | null | undefined,
  documents: readonly LegalDocument[],
): boolean {
  return documents.every((document) => versions?.[document] === LEGAL_DOCUMENT_VERSIONS[document]);
}
