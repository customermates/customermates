import { failureUnwindCause, unwindFailure } from "@/core/validation/failure-unwind";
import type { RecordRevisionChange } from "./record-revision.schema";

import type { ConfigurationChange, ConfigurationPreview } from "./configuration.schema";
import type { RecordField, RecordModel } from "./record-model.schema";
import type { RecordConfirmationRepo } from "@/features/record-confirmation/record-confirmation.repo";
import type { ConfigurationConsumerCleanup, RecordDefinitionDeletion, RecordRepo } from "./record.repo";
import type { RecordAccess } from "./record-access";
import type { DroppedViewReferences } from "@/features/trash/trash.schema";

import {
  applyConfigurationLifecycle,
  assignMissingNameFields,
  deletionReference,
  isLifecycleOperation,
  type ConfigurationDeletionRecord,
} from "./configuration-lifecycle";
import { UserAccessor } from "@/core/base/user-accessor";
import { configurationReferences } from "./configuration-references";
import {
  applyConfigurationOperations,
  grantsAfter,
  reorderConfiguredFields,
  type ConfigurationGrants,
} from "./configuration-operations";
import { collectConsumerImpact, configurationTypeChanges, recordPages } from "./configuration-consumer-impact";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { normalizeRecordScalar } from "./record-value-normalization";
import { calculationDependencyHash } from "./calculation-dependency-hash";
import { RecordModelSchema } from "./record-model.schema";
import {
  becameMultiplePictureUrl,
  recordNameIssues,
  recordPictureIssues,
  validateRecordModel,
} from "./record-model-validation";
import { SYNCHRONOUS_RECORD_LIMIT } from "./record-calculation.service";
import {
  configurationInputFields,
  configurationInputValue,
  configurationValueExample,
} from "./record-configuration-values";
import { duplicateNameIssues } from "./record-names";
import { nestedSublistIssues } from "./record-sublist-nesting";
import { widensAccessBeyondRole } from "./list-access";

const CONFIGURATION_SYNCHRONOUS_RECORD_LIMIT = 50;

export type PreparedConfiguration = {
  change: RecordRevisionChange;
  model: RecordModel;
  preview: ConfigurationPreview;
  deletion: RecordDefinitionDeletion | null;
  cleanups: ConfigurationConsumerCleanup[];
  grants: ConfigurationGrants;
  affectedTypeIds: string[];
};

export function canConfigureRecords(input: ConfigurationChange, policy: RecordAccess): boolean {
  return Boolean(
    policy.actor &&
      (policy.canManageSchema ||
        (policy.canManageRoles && input.operations.every((operation) => operation.operation === "setTypeGrants"))),
  );
}

function selectableOptions(field: RecordField | undefined): RecordField["options"] {
  return field?.valueType === "select" && field.behavior.kind === "input" ? field.options : [];
}

export class RecordConfigurationService extends UserAccessor {
  constructor(
    private records: RecordRepo,
    private confirmations?: Pick<RecordConfirmationRepo, "findConfirmationRules">,
  ) {
    super();
  }

  async prepare(
    input: ConfigurationChange,
    current: RecordModel,
    policy: RecordAccess,
    stagedModel?: RecordModel,
  ): Promise<PreparedConfiguration> {
    if (!canConfigureRecords(input, policy)) throw unwindFailure(CustomErrorCode.permissionDenied, "authorization");
    if (input.expectedRevision !== current.revision)
      throw unwindFailure(CustomErrorCode.recordSchemaChanged, "conflict");
    const references = configurationReferences(input, () => this.companyId);
    const model = structuredClone(current);
    model.revision++;
    const previousGrants =
      !policy.isAdmin ||
      input.operations.some(
        (operation) => operation.operation === "setTypeGrants" || operation.operation === "createType",
      )
        ? await this.records.getGrants()
        : [];
    const { grants, reorderedTypes } = await applyConfigurationOperations(model, current, input, {
      companyId: () => this.companyId,
      policy,
      references,
      previousGrants,
      validRoles: (roleIds) => this.records.validRecordRolesCompanyWide(roleIds),
    });
    const addedTypes = model.types.filter((type) => !current.types.some((candidate) => candidate.id === type.id));
    if (addedTypes.length) {
      const deletedLists = await this.records.getDeletedLists();
      if (addedTypes.some((type) => deletedLists.some((list) => list.typeId === type.id)))
        throw unwindFailure(CustomErrorCode.recordConfigurationInvalid);
    }
    const deletionTargets = [
      ...input.operations.flatMap((operation) => (isLifecycleOperation(operation) ? [operation.target] : [])),
      ...model.fields
        .filter((field) =>
          becameMultiplePictureUrl(
            field,
            current.fields.find((candidate) => candidate.id === field.id),
          ),
        )
        .map((field) => ({ kind: "field" as const, id: field.id })),
    ];
    const lifecycleRecords = deletionTargets.length
      ? await this.records.getConfigurationDeletions(deletionTargets)
      : new Map<string, ConfigurationDeletionRecord>();
    const lifecycle = input.operations.some(isLifecycleOperation)
      ? applyConfigurationLifecycle(
          model,
          input.operations,
          lifecycleRecords,
          input.operations.some((operation) => operation.operation === "restore")
            ? await this.records.getConfigurationTrashTargetIds()
            : undefined,
        )
      : null;
    const trashedTypeIds = (lifecycle?.deletions ?? [])
      .flatMap(({ target, cascade }) => [target, ...cascade])
      .flatMap((target) => (target.kind === "type" ? [target.id] : []));
    if (trashedTypeIds.some((typeId) => policy.readScope(typeId) !== "all" || !policy.allowed(typeId, "delete")))
      throw unwindFailure(CustomErrorCode.permissionDenied, "authorization");
    if (lifecycle?.removed?.typeIds.length && !policy.canManageRoles)
      throw unwindFailure(CustomErrorCode.permissionDenied, "authorization");
    if (lifecycle?.removed?.channelTypeIds.some((typeId) => !policy.isAdmin && !policy.allowed(typeId, "readAll")))
      throw unwindFailure(CustomErrorCode.permissionDenied, "authorization");
    await this.keepProtectedChoices(current, model);
    const deletedTypeIds = new Set(
      lifecycle?.deletedTargets.filter((target) => target.kind === "type").map((target) => target.id),
    );
    const cause = lifecycle?.deletions[0] ? deletionReference(current, lifecycle.deletions[0].target) : null;
    const blockers = [...(lifecycle?.blockers ?? [])];
    const cleaned = [...(lifecycle?.cleaned ?? [])];
    const cleanups: ConfigurationConsumerCleanup[] = [];
    reorderConfiguredFields(model, reorderedTypes);
    assignMissingNameFields(model);
    if (!RecordModelSchema.safeParse(model).success) throw unwindFailure(CustomErrorCode.recordConfigurationInvalid);
    if (
      !policy.isAdmin &&
      widensAccessBeyondRole(
        { model: current, grants: previousGrants },
        { model, grants: grantsAfter(previousGrants, grants) },
        policy.actor?.role?.id ?? "",
      )
    )
      throw unwindFailure(CustomErrorCode.roleExceedsOwnPermissions, "authorization");
    const validation = validateRecordModel(model);
    const accepted = stagedModel?.revision === model.revision ? stagedModel : current;
    const droppedBindings = [...lifecycleRecords.values()].flatMap((record) => record.bindings ?? []);
    validation.issues.push(
      ...duplicateNameIssues(model, current),
      ...nestedSublistIssues(model, current),
      ...recordNameIssues(model, accepted),
      ...recordPictureIssues(model, accepted, droppedBindings),
    );
    const removed = lifecycle?.removed ? { deletion: lifecycle.removed } : null;
    const readsFully = (typeId: string) =>
      policy.isAdmin || !current.types.some((type) => type.id === typeId) || policy.readScope(typeId) === "all";
    if (removed) {
      for (const typeId of removed.deletion.typeIds)
        if (!readsFully(typeId)) validation.issues.push({ code: "deletion_requires_read_all", typeId });
      for (const fieldId of removed.deletion.fieldIds) {
        const field = current.fields.find((candidate) => candidate.id === fieldId);
        if (!field || removed.deletion.typeIds.includes(field.typeId) || readsFully(field.typeId)) continue;
        const stored = await this.records.countDefinitionDeletion({
          typeIds: [],
          fieldIds: [fieldId],
          relationIds: [],
          channelTypeIds: [],
        });
        if (stored.values)
          validation.issues.push({ code: "deletion_requires_read_all", fieldId, typeId: field.typeId });
      }
      for (const typeId of removed.deletion.channelTypeIds) {
        if (removed.deletion.typeIds.includes(typeId) || readsFully(typeId)) continue;
        const stored = await this.records.countDefinitionDeletion({
          typeIds: [],
          fieldIds: [],
          relationIds: [],
          channelTypeIds: [typeId],
        });
        if (stored.identifiers) validation.issues.push({ code: "deletion_requires_read_all", typeId });
      }
    }
    const approvals = new Map(
      input.operations
        .filter((operation) => operation.operation === "publishSummary")
        .map((operation) => [references.resolve(operation.fieldId), operation]),
    );
    for (const field of model.fields) {
      if (field.behavior.kind === "input" && field.behavior.defaultValue)
        normalizeRecordScalar(field.behavior.defaultValue, field);
      const approval = approvals.get(field.id);
      if (approval) {
        if (!policy.isAdmin) throw unwindFailure(CustomErrorCode.permissionDenied, "authorization");
        if (approval.dependencyHash !== calculationDependencyHash(field, model)) {
          validation.issues.push({
            code: "summary_approval_changed",
            fieldId: field.id,
          });
        } else field.publishedSummary = approval.published;
      } else {
        const existing = current.fields.find((candidate) => candidate.id === field.id);
        if (
          existing?.publishedSummary &&
          field.behavior.kind !== "input" &&
          calculationDependencyHash(existing, current) !== calculationDependencyHash(field, model)
        ) {
          validation.issues.push({
            code: "summary_approval_required",
            fieldId: field.id,
          });
        }
      }
    }
    for (const grant of grants) {
      if (!model.types.some((type) => type.id === grant.typeId && !type.embedded)) {
        validation.issues.push({
          code: "invalid_grant_type",
          typeId: grant.typeId,
        });
      }
    }
    const { changedTypes, viewTypes } = configurationTypeChanges(
      current,
      model,
      lifecycle?.removed?.channelTypeIds,
      validation.issues,
    );
    const droppedViewReferences: DroppedViewReferences[] = [];
    await collectConsumerImpact(
      current,
      model,
      { viewTypes, deletedTypeIds, cause },
      {
        detailLayouts: recordPages(
          (cursor) => this.records.getDetailLayoutsCompanyWide([...viewTypes], cursor),
          (layout) => layout.id,
        ),
        viewStates: recordPages(
          (cursor) => this.records.getViewStatesCompanyWide([...viewTypes], cursor),
          (state) => state.key,
        ),
        widgetMeasures: recordPages(
          (cursor) => this.records.getWidgetMeasuresCompanyWide(cursor),
          (widget) => widget.id,
        ),
        activityWidgets: recordPages(
          (cursor) => this.records.getActivityWidgetQueriesCompanyWide(cursor),
          (widget) => widget.id,
        ),
        recordWidgets: recordPages(
          (cursor) => this.records.getRecordWidgetQueriesCompanyWide(cursor),
          (widget) => widget.id,
        ),
        eventSubscriptions: recordPages(
          (cursor) => this.records.getEventSubscriptionsCompanyWide(cursor),
          (subscription) => subscription.id,
        ),
      },
      { issues: validation.issues, blockers, cleaned, cleanups, droppedViewReferences },
    );
    const affectedRecords = await this.records.countRecordsCompanyWide([...changedTypes]);
    const affectedReadable = [...changedTypes].every(readsFully);
    const inputs = configurationInputFields(current, model);
    const inputTypes = [...new Set(inputs.map((field) => field.typeId))];
    const checkedTypes = inputTypes.filter(readsFully);
    const validationCount = await this.records.countRecordsCompanyWide(checkedTypes);
    const dataValidation =
      checkedTypes.length < inputTypes.length || validationCount > SYNCHRONOUS_RECORD_LIMIT ? "staged" : "complete";
    if (validationCount <= SYNCHRONOUS_RECORD_LIMIT) {
      const invalid = new Map<string, { typeId: string; count: number; examples: string[] }>();
      for (const typeId of checkedTypes) {
        const refs = await this.records.getRecordRefsCompanyWide(typeId, undefined, SYNCHRONOUS_RECORD_LIMIT + 1, {
          includeTrash: true,
        });
        const rows = await this.records.getRecordsCompanyWide(refs, { includeTrash: true });
        for (const row of rows) {
          for (const field of inputs.filter((field) => field.typeId === typeId)) {
            const before = current.fields.find((candidate) => candidate.id === field.id);
            try {
              configurationInputValue(row, before, field);
            } catch (error) {
              if (!failureUnwindCause(error)) throw error;
              const entry = invalid.get(field.id) ?? { typeId, count: 0, examples: [] };
              const example = configurationValueExample(row, before);
              entry.count += 1;
              if (example !== null && entry.examples.length < 3 && !entry.examples.includes(example))
                entry.examples.push(example);
              invalid.set(field.id, entry);
            }
          }
        }
      }
      for (const [fieldId, { typeId, count, examples }] of invalid)
        validation.issues.push({ code: "existing_values_incompatible", fieldId, typeId, count, examples });
    }
    const deletionCounts = removed ? await this.records.countDefinitionDeletion(removed.deletion) : null;
    const deletionReadable =
      !removed ||
      [
        ...removed.deletion.typeIds,
        ...removed.deletion.channelTypeIds,
        ...removed.deletion.fieldIds.flatMap(
          (fieldId) => current.fields.find((field) => field.id === fieldId)?.typeId ?? [],
        ),
        ...removed.deletion.relationIds.flatMap((relationId) => {
          const relation = current.relationships.find((candidate) => candidate.id === relationId);
          return relation ? [relation.sourceTypeId, relation.targetTypeId] : [];
        }),
      ].every(readsFully);
    const hiddenDeletion =
      !deletionReadable &&
      Boolean(
        deletionCounts &&
          (deletionCounts.records || deletionCounts.values || deletionCounts.links || deletionCounts.identifiers),
      );
    const deletion =
      deletionCounts && hiddenDeletion
        ? { ...deletionCounts, records: null, values: null, links: null, identifiers: null, identifierRecords: null }
        : deletionCounts;
    return {
      change: {
        version: 1,
        source: { kind: "configuration" },
        causeId: input.idempotencyKey,
        expectedRevision: current.revision,
        configuration: input,
        ...(lifecycle?.deletions.length
          ? {
              deletions: lifecycle.deletions.map((deletion) => ({
                ...deletion,
                ...(droppedViewReferences.length ? { droppedViewReferences } : {}),
              })),
            }
          : {}),
        references: [...references.references].map(([reference, id]) => ({
          reference,
          id,
        })),
        grants: grants.map(({ typeId, grants: after }) => ({
          typeId,
          before: previousGrants
            .filter((grant) => grant.typeId === typeId)
            .map(({ roleId, actions }) => ({ roleId, actions })),
          after,
        })),
      },
      model,
      grants,
      deletion: lifecycle?.removed ?? null,
      cleanups,
      affectedTypeIds: [...changedTypes],
      preview: {
        expectedRevision: current.revision,
        nextRevision: model.revision,
        valid: !validation.issues.length && !blockers.length,
        execution: affectedRecords > CONFIGURATION_SYNCHRONOUS_RECORD_LIMIT ? "background" : "synchronous",
        dataValidation,
        affectedRecords: affectedReadable || affectedRecords === 0 ? affectedRecords : null,
        hiddenRecords: (!affectedReadable && affectedRecords > 0) || hiddenDeletion,
        references: [...references.references].map(([reference, id]) => ({
          reference,
          id,
        })),
        issues: validation.issues,
        calculations: model.fields
          .filter((field) => !field.archived && field.behavior.kind !== "input")
          .map((field) => ({
            fieldId: field.id,
            dependencyHash: calculationDependencyHash(field, model),
          })),
        ...(lifecycle ? { deletion: { blockers, cleaned, removed: deletion } } : {}),
      },
    };
  }

  private async keepProtectedChoices(current: RecordModel, model: RecordModel) {
    const changed = current.fields.flatMap((field) => {
      const next = model.fields.find((candidate) => candidate.id === field.id);
      const labels = new Map(selectableOptions(next).map(({ id, label }) => [id, label]));
      return selectableOptions(field)
        .filter((option) => labels.get(option.id) !== option.label)
        .map((option) => ({ field, option }));
    });
    if (!changed.length || !this.confirmations) return;

    const rules = await this.confirmations.findConfirmationRules();
    const refused = changed.find(({ field, option }) =>
      rules.some((rule) => rule.fieldId === field.id && rule.optionId === option.id),
    );
    if (!refused) return;
    const { field, option } = refused;
    const inTrash = field.archived || current.types.some((type) => type.id === field.typeId && type.archived);
    throw unwindFailure(
      inTrash ? CustomErrorCode.recordConfirmationProtectsTrash : CustomErrorCode.recordConfirmationProtectsChoice,
      "conflict",
      [],
      { field: field.label, value: option.label },
    );
  }
}
