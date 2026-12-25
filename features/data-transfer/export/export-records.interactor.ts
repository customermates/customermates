import { recordChannelsEnabled } from "@/features/records/record-channels";
import { z } from "zod";

import type { RecordRepo, StoredRecord } from "@/features/records/record.repo";
import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordDto, RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordExport, RecordExportLink } from "@/features/data-transfer/record-transfer.schema";
import type { Validated } from "@/core/validation/validation.utils";
import type { EventService } from "@/features/event/event.service";

import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { AllowInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";
import { Validate } from "@/core/decorators/validate.decorator";
import { runInTransaction } from "@/core/decorators/transaction-runner";
import { fail, failAuthorization, failNotFound } from "@/core/validation/interactor-failure-server";
import { unwoundFailure } from "@/core/validation/unwound-failure";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { MINUTE_MS } from "@/core/utils/date";
import { TimeZoneSchema } from "@/core/validation/time-zone.schema";
import { recordDto, withRecordFiles } from "@/features/records/record-dto";
import { RECORD_EXPORT_LIMIT, RECORD_EXPORT_LINK_LIMIT } from "@/features/data-transfer/record-transfer.schema";
import { RecordQuerySchema } from "@/features/records/record-query.schema";
import { invalidRecordQueryPart } from "@/features/records/record-query-validation";
import { DomainEvent } from "@/features/event/domain-events";

const PAGE_SIZE = 250;
const EXPORT_LIMITS = { records: RECORD_EXPORT_LIMIT, links: RECORD_EXPORT_LINK_LIMIT };

const RecordExportFormatSchema = z
  .enum(["json", "xlsx"])
  .describe(
    "json (default) returns the schema-aware record document that import accepts; xlsx returns an Excel workbook with one sheet per list.",
  );
export type RecordExportFormat = z.infer<typeof RecordExportFormatSchema>;

export const ExportRecordsSchema = RecordQuerySchema.pick({
  typeId: true,
  search: true,
  filters: true,
  relatedFilters: true,
  relationships: true,
  sort: true,
}).extend({
  format: RecordExportFormatSchema.optional(),
  page: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("JSON only: export one page of top-level records with their sub-list rows and links. Starts at 1."),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe(`JSON only: top-level records per page (default ${PAGE_SIZE} when page is set).`),
  timeZone: TimeZoneSchema.optional().describe(
    "xlsx only: the IANA time zone the times are written in, such as Europe/Berlin; the headings of columns with times then name it. Without it, times are in UTC.",
  ),
});
export type ExportRecordsInput = z.infer<typeof ExportRecordsSchema>;

type LoadedRecordAccess = Awaited<ReturnType<RecordAccessPolicy["load"]>>;

@AllowInDemoMode
@TenantInteractor()
export class ExportRecordsInteractor extends AuthenticatedInteractor<ExportRecordsInput, RecordExport> {
  constructor(
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
    private events: EventService,
  ) {
    super();
  }

  @Validate(ExportRecordsSchema)
  async invoke(input: ExportRecordsInput): Validated<RecordExport> {
    const exported = await runInTransaction(
      async () => {
        const [model, policy] = await Promise.all([this.records.getModel(), this.policy.load()]);
        return collectRecordExport(this.records, policy, model, input);
      },
      { readOnly: true, timeout: 2 * MINUTE_MS },
    ).catch(unwoundFailure);
    if (exported.ok) {
      await this.events.publish(
        DomainEvent.RECORDS_EXPORTED,
        recordsExportedEvent(exported.data.typeId, exported.data.records.length),
      );
    }
    return exported;
  }
}

export function recordsExportedEvent(typeId: string, rowCount: number) {
  return { entityId: typeId, payload: { typeId, rowCount, truncated: false, scope: "view" as const } };
}

export async function collectRecordExport(
  repo: RecordRepo,
  policy: LoadedRecordAccess,
  model: RecordModel,
  input: ExportRecordsInput,
): Validated<RecordExport> {
  if (!policy.actor) return failAuthorization(CustomErrorCode.permissionDenied);
  const type = model.types.find((item) => item.id === input.typeId && !item.archived);
  if (!type || !policy.canReadType(type.id)) return failNotFound(CustomErrorCode.recordTypeNotFound);

  const query = RecordQuerySchema.parse({
    typeId: input.typeId,
    search: input.search,
    filters: input.filters,
    relatedFilters: input.relatedFilters,
    relationships: input.relationships,
    sort: input.sort,
    page: input.page ?? 1,
    pageSize: input.pageSize ?? PAGE_SIZE,
  });
  const paged = input.page !== undefined || input.pageSize !== undefined;
  const invalid = invalidRecordQueryPart(query, model);
  if (invalid) return fail(CustomErrorCode.recordValueInvalid, [invalid]);
  const access = policy.access(model.types.filter((item) => !item.archived).map((item) => item.id));
  const activeTypes = new Set(model.types.filter((item) => !item.archived).map((item) => item.id));
  const activeRelationships = new Set(
    model.relationships
      .filter(
        (relation) =>
          !relation.archived && activeTypes.has(relation.sourceTypeId) && activeTypes.has(relation.targetTypeId),
      )
      .map((relation) => relation.id),
  );
  const records: RecordDto[] = [];
  const links: RecordExportLink[] = [];
  let processedLinkCount = 0;
  const checkedTargets = new Map<string, boolean>();
  const appendPage = async (pageTypeId: string, pageRows: StoredRecord[], visibleFields: Map<string, Set<string>>) => {
    if (records.length + pageRows.length > RECORD_EXPORT_LIMIT) return false;
    const identities = recordChannelsEnabled(model, pageTypeId)
      ? await repo.getRecordIdentitiesCompanyWide(
          pageTypeId,
          pageRows.map((record) => record.id),
        )
      : null;
    records.push(
      ...(await withRecordFiles(
        pageRows.map((row) => ({
          ...recordDto(row, model, visibleFields.get(row.id) ?? new Set(), policy.memberScope),
          ...(identities ? { identities: identities.get(row.id) ?? [] } : {}),
        })),
        repo,
      )),
    );
    const candidateLinks = await repo.getOutgoingLinksCompanyWide(
      pageTypeId,
      pageRows.map((record) => record.id),
      RECORD_EXPORT_LINK_LIMIT - processedLinkCount + 1,
    );
    processedLinkCount += candidateLinks.length;
    if (processedLinkCount > RECORD_EXPORT_LINK_LIMIT) return false;
    const visibleLinks = candidateLinks.filter((link) => activeRelationships.has(link.relationId));
    const targetRefs = new Map<string, RecordRef>(
      visibleLinks
        .filter((link) => !checkedTargets.has(`${link.target.typeId}:${link.target.recordId}`))
        .map((link) => [`${link.target.typeId}:${link.target.recordId}`, link.target] as const),
    );
    const targets = await repo.getRecordsCompanyWide([...targetRefs.values()]);
    const targetsByKey = new Map(targets.map((target) => [`${target.typeId}:${target.id}`, target]));
    for (const link of visibleLinks) {
      const key = `${link.target.typeId}:${link.target.recordId}`;
      let readable = checkedTargets.get(key);
      if (readable === undefined) {
        const target = targetsByKey.get(key);
        readable = Boolean(target && (await policy.canRead(target)));
        checkedTargets.set(key, readable);
      }
      if (readable) links.push(link);
    }
    return true;
  };

  let total = 0;
  if (paged) {
    const result = await repo.query(query, model, access, policy.memberScope);
    total = result.total;
    if (!(await appendPage(type.id, result.records, result.visibleFields)))
      return fail(CustomErrorCode.recordExportTooLarge, [], EXPORT_LIMITS);
  } else {
    for (let page = 1; ; page += 1) {
      const result = await repo.query({ ...query, page }, model, access, policy.memberScope);
      if (result.total > RECORD_EXPORT_LIMIT || !(await appendPage(type.id, result.records, result.visibleFields)))
        return fail(CustomErrorCode.recordExportTooLarge, [], EXPORT_LIMITS);
      if (records.length >= result.total || result.records.length === 0) break;
    }
  }

  const visitedTypes = new Set([type.id]);
  let parentTypes = [type.id];
  while (parentTypes.length) {
    const nextTypes: string[] = [];
    for (const parentTypeId of parentTypes) {
      const parentIds = records.filter((row) => row.ref.typeId === parentTypeId).map((row) => row.ref.recordId);
      for (const childType of model.types.filter(
        (candidate) =>
          candidate.embedded &&
          !candidate.archived &&
          !visitedTypes.has(candidate.id) &&
          model.relationships.some(
            (relation) =>
              relation.id === candidate.parentRelationshipId &&
              !relation.archived &&
              relation.targetTypeId === parentTypeId,
          ),
      )) {
        visitedTypes.add(childType.id);
        nextTypes.push(childType.id);
        const parentRelationId = childType.parentRelationshipId;
        if (!parentIds.length || !parentRelationId) continue;
        for (let offset = 0; offset < parentIds.length; offset += 100) {
          let afterId: string | undefined;
          for (;;) {
            const childRows = await repo.getEmbeddedChildrenCompanyWide(
              childType.id,
              parentRelationId,
              parentIds.slice(offset, offset + 100),
              afterId,
              PAGE_SIZE,
            );
            const visibleFields = await repo.getVisibleFieldsCompanyWide(
              childRows.map((row) => ({
                typeId: row.typeId,
                recordId: row.id,
              })),
              model,
              access,
            );
            if (!(await appendPage(childType.id, childRows, visibleFields)))
              return fail(CustomErrorCode.recordExportTooLarge, [], EXPORT_LIMITS);
            if (childRows.length < PAGE_SIZE) break;
            const last = childRows.at(-1);
            if (!last) break;
            afterId = last.id;
          }
        }
      }
    }
    parentTypes = nextTypes;
  }

  return {
    ok: true as const,
    data: {
      format: "customermates-records" as const,
      version: 1 as const,
      typeId: type.id,
      schemaRevision: model.revision,
      exportedAt: new Date().toISOString(),
      records,
      links,
      ...(paged ? { total, nextPage: query.page * query.pageSize < total ? query.page + 1 : null } : {}),
    },
  };
}
