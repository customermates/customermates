import type { Metadata } from "next";

import { cache, Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { openedTitle } from "@/core/navigation/opened-title";
import { interactorFailureKind, type InteractorOutcome } from "@/core/validation/validation.utils";
import type { RecordEditorResult } from "@/features/records/get-record-editor.interactor";
import type { RecordHeading } from "@/features/records/get-record-heading.interactor";
import type { RecordRef } from "@/features/records/record-model.schema";
import type { TrashedRecordInfo } from "@/features/trash/trash.schema";
import { RecordRefSchema } from "@/features/records/record-model.schema";
import { recordDisplayName } from "@/features/records/record-display-name";
import { getGetRecordEditorInteractor, getGetRecordHeadingInteractor, getGetTrashedRecordInteractor } from "@/core/di";
import { requireAccess } from "@/features/auth/next/require";
import { PageContainer } from "@/components/shared/page-container";
import { EntityDetailRouteLoading } from "@/components/entity-detail/entity-detail-route-loading";
import { RecordAccessDeniedPage } from "@/components/records/record-access-denied";
import { getOptionalP13n } from "@/features/p13n/next/get-optional-p13n";
import { RecordDetailPage } from "../components/record-detail-page";
import { recordDetailKey } from "@/features/records/record-detail-layout.schema";
import { recordPanelsP13nId, recordPanelWidths } from "../components/record-panels-personalization";

type Props = { params: Promise<{ typeId: string; recordId: string }> };

const readLiveHeading = cache((typeId: string, recordId: string) =>
  getGetRecordHeadingInteractor().invoke({ typeId, recordId }),
);

const readTrashed = cache((typeId: string, recordId: string) =>
  getGetTrashedRecordInteractor().invoke({ typeId, recordId }),
);

async function recordOrTrashed(
  editor: InteractorOutcome<RecordEditorResult>,
  ref: RecordRef,
): Promise<(RecordEditorResult & { trash?: TrashedRecordInfo }) | "denied"> {
  if (editor.ok) return editor.data;
  const trashed = await readTrashed(ref.typeId, ref.recordId);
  if (trashed.ok) return trashed.data;
  const kinds = [editor.error, trashed.error].map(interactorFailureKind);
  if (kinds.includes("authorization")) return "denied";
  if (kinds[0] === "not_found") notFound();
  throw editor.error;
}

async function readHeading({ typeId, recordId }: RecordRef): Promise<InteractorOutcome<RecordHeading>> {
  const live = await readLiveHeading(typeId, recordId);
  if (live.ok || interactorFailureKind(live.error) !== "not_found") return live;
  const trashed = await readTrashed(typeId, recordId);
  if (!trashed.ok) return trashed;
  const { model, record } = trashed.data;
  const type = model.types.find((candidate) => candidate.id === typeId);
  const title = record?.fields.find((field) => field.fieldId === type?.primaryFieldId)?.result;
  return type ? { ok: true, data: { title, label: type.label, pluralLabel: type.pluralLabel } } : live;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations();
  const page = { title: t("RecordModel.records") };
  const { typeId, recordId } = await params;
  const parsed = RecordRefSchema.safeParse({ typeId, recordId });
  if (!parsed.success) return page;
  await requireAccess();
  const heading = await readHeading(parsed.data);
  if (!heading.ok) {
    const denied = interactorFailureKind(heading.error) === "authorization";
    return denied ? { title: { absolute: t("AccessDeniedPage.documentTitle") } } : page;
  }
  const { title, label, pluralLabel } = heading.data;
  return { title: openedTitle(recordDisplayName(title, label, t), pluralLabel) };
}

async function recordExists(ref: RecordRef): Promise<boolean> {
  const heading = await readHeading(ref);
  return heading.ok || interactorFailureKind(heading.error) !== "not_found";
}

export default async function RecordPage({ params }: Props) {
  await requireAccess();
  const { typeId, recordId } = await params;
  const parsed = RecordRefSchema.safeParse({ typeId, recordId });
  if (!parsed.success) notFound();
  if (!(await recordExists(parsed.data))) notFound();
  return (
    <Suspense
      key={`${parsed.data.typeId}:${parsed.data.recordId}`}
      fallback={
        <PageContainer padded={false}>
          <EntityDetailRouteLoading />
        </PageContainer>
      }
    >
      <RecordPageContent recordRef={parsed.data} />
    </Suspense>
  );
}

async function RecordPageContent({ recordRef }: { recordRef: RecordRef }) {
  const [editor, panelLayout, migratedDetail] = await Promise.all([
    getGetRecordEditorInteractor().invoke(recordRef),
    getOptionalP13n(recordPanelsP13nId(recordRef.typeId)),
    getOptionalP13n(recordDetailKey(recordRef.typeId)),
  ]);
  const loaded = await recordOrTrashed(editor, recordRef);
  if (loaded === "denied") return <RecordAccessDeniedPage />;
  const { trash, ...initial } = loaded;
  return (
    <PageContainer padded={false}>
      <RecordDetailPage
        key={`${recordRef.typeId}:${recordRef.recordId}`}
        initial={initial}
        panelLayoutInitial={recordPanelWidths(panelLayout, migratedDetail)}
        trash={trash}
      />
    </PageContainer>
  );
}
