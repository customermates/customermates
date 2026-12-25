import type { Metadata } from "next";
import type { TrashedRecordInfo } from "@/features/trash/trash.schema";

import { cache, Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { appRedirectHref } from "@/features/auth/next/app-redirect";
import { RecordRefSchema } from "@/features/records/record-model.schema";

import {
  getGetExampleRecordsNoticeInteractor,
  getGetPlanUsageInteractor,
  getGetRecordModelInteractor,
  getGetRecordPresentationInteractor,
  getQueryTrashInteractor,
} from "@/core/di";
import { ExampleRecordsNotice } from "@/app/components/example-records/example-records-notice";
import { PlanLimitNotice } from "@/app/components/upsell/plan-limit-notice";
import { requireAccess } from "@/features/auth/next/require";
import { readSurfaceParams } from "@/core/data-view/next/read-surface-params";
import { recordSurfaceKey } from "@/core/data-view/data-view-keys";
import { unwrapPage } from "@/core/validation/next/unwrap-page";
import { interactorFailureKind } from "@/core/validation/validation.utils";
import { PageContainer } from "@/components/shared/page-container";
import { RecordsPageView } from "./components/records-page-view";
import { RecordListTrashView } from "./components/record-list-trash-view";
import { RecordsRouteLoading } from "./components/records-route-loading";

type SearchParams = Record<string, string | string[] | undefined>;
type Props = { params: Promise<{ typeId: string }>; searchParams: Promise<SearchParams> };

function withoutView(searchParams: SearchParams): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (key === "view" || value === undefined) continue;
    for (const entry of Array.isArray(value) ? value : [value]) query.append(key, entry);
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
}

type TrashedListInfo = { label: string; trash: TrashedRecordInfo };

async function trashedList(typeId: string): Promise<TrashedListInfo | null> {
  const result = await getQueryTrashInteractor().invoke({ kinds: ["list"], typeIds: [typeId], page: 1, pageSize: 1 });
  const item = result.ok ? result.data.items.find((entry) => entry.targetId === typeId) : undefined;
  if (!item) return null;
  return {
    label: item.label,
    trash: {
      itemId: item.id,
      deletedAt: item.deletedAt,
      expiresAt: item.expiresAt,
      daysLeft: item.daysLeft,
      deletedBy: item.deletedBy,
      canRestore: true,
    },
  };
}

function TrashedList({ typeId, trashed }: { typeId: string; trashed: TrashedListInfo }) {
  return (
    <PageContainer padded={false}>
      <RecordListTrashView key={typeId} label={trashed.label} trash={trashed.trash} typeId={typeId} />
    </PageContainer>
  );
}

const readList = cache((typeId: string) => getGetRecordModelInteractor().invoke({ typeIds: [typeId] }));

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { typeId } = await params;
  const page = (await getTranslations())("RecordModel.records");
  if (!RecordRefSchema.shape.typeId.safeParse(typeId).success) return { title: page };
  await requireAccess();
  const listed = await readList(typeId);
  const type = listed.ok ? listed.data.types.find((candidate) => candidate.id === typeId) : undefined;
  return { title: type?.pluralLabel ?? page };
}

export default async function RecordsPage({ params, searchParams }: Props) {
  await requireAccess();
  const { typeId } = await params;
  if (!RecordRefSchema.shape.typeId.safeParse(typeId).success) notFound();
  const listed = await readList(typeId);
  if (!listed.ok && interactorFailureKind(listed.error) === "not_found") {
    const trashed = await trashedList(typeId);
    if (!trashed) notFound();
    return <TrashedList trashed={trashed} typeId={typeId} />;
  }
  return (
    <Suspense key={typeId} fallback={<RecordsRouteLoading />}>
      <RecordsPageContent searchParams={searchParams} typeId={typeId} />
    </Suspense>
  );
}

async function RecordsPageContent({ typeId, searchParams }: { typeId: string; searchParams: Promise<SearchParams> }) {
  const raw = await searchParams;
  const query = await readSurfaceParams(recordSurfaceKey(typeId), raw);
  const outcome = await getGetRecordPresentationInteractor().invoke({ typeId, params: query });
  const trashed =
    !outcome.ok && interactorFailureKind(outcome.error) === "not_found" ? await trashedList(typeId) : null;
  if (trashed) return <TrashedList trashed={trashed} typeId={typeId} />;
  const presentation = await unwrapPage(Promise.resolve(outcome));
  if (query.viewId !== undefined && presentation.result.activeViewKey !== query.viewId)
    redirect(await appRedirectHref(`/records/${typeId}${withoutView(raw)}`));
  const [usage, examples] = await Promise.all([
    unwrapPage(getGetPlanUsageInteractor().invoke()),
    unwrapPage(getGetExampleRecordsNoticeInteractor().invoke()),
  ]);
  return (
    <PageContainer padded={false}>
      {usage.limits ? (
        <PlanLimitNotice
          className="mx-4 mt-3 w-auto md:mx-6"
          kind="records"
          limit={usage.limits.maxRecords}
          used={usage.usage.records}
        />
      ) : null}

      <ExampleRecordsNotice className="mx-4 mt-3 w-auto md:mx-6" initial={examples} />

      <RecordsPageView key={typeId} presentation={presentation} />
    </PageContainer>
  );
}
