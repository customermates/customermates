import type { CalendarWidgetQuery } from "@/features/widget/record-calendar-widget.schema";
import type { MapWidgetQuery } from "@/features/widget/record-map-widget.schema";
import type { RecordIdentityProvider } from "@/generated/prisma";
import type { RecordActivityQuery } from "@/features/activities/record-activities.schema";
import type { EventVia } from "@/core/types/event-via";
import type { DataViewState } from "@/core/data-view/data-view-state.schema";
import type {
  Action,
  CrmRecord,
  Prisma,
  RecordOperation,
  RecordSchemaState,
  RecordTypeGrant,
  RecordValue,
} from "@/generated/prisma";
import type {
  CalculatedValue,
  RecordModel,
  RecordRef,
  RecordMember,
  RecordRelationshipSummary,
  RecordPathSummary,
  RecordFileSummary,
} from "./record-model.schema";
import type { RecordPathSelection } from "./record-relationship-path.schema";
import type { RecordRelationshipSelection } from "./record-column.schema";
import type { RecordAccessMap, RecordQuery, RecordReadScope, SavedValueAccess } from "./record-query.schema";
import type { RecordGroupingResult } from "./record-grouping.schema";
import type { RecordMeasure } from "./record-measure.schema";
import type { MeasureRow } from "./record-measure";
import type { RecordSearchRequest, RecordSearchRow } from "./record-search-query";
import type { RecordIdentity, RecordIdentityInput } from "./record-identity.schema";
import type { RecordDetailLayout } from "./record-detail-layout.schema";
import type { RecordRevisionChange } from "./record-revision.schema";
import type { RecordEventSubscriptionDefinition } from "./record-event-subscription.schema";
import type { ConfigurationPreview, ConfigurationTarget } from "./configuration.schema";
import type { ConfigurationDeletionRecord } from "./configuration-lifecycle";
import type { RecordSubscriptionConfigurationRepo } from "./record-subscription-configuration.repo";
import type { RecordOperationUpdate } from "./provider-avatar-record.repo";
import type { RecordWidgetConfigurationRepo } from "@/features/widget/record-widget-configuration.repo";
import type { RecordViewConfigurationRepo } from "@/features/data-view/record-view-configuration.repo";
import type { RecordPersonalizationRepo } from "@/features/p13n/record-personalization.repo";
import type { RecordTrashItemRepo } from "@/features/trash/record-trash-item.repo";
import type { RecordEventLogRepo } from "@/features/event/record-event-log.repo";
import type { RecordWebhookConfigurationRepo } from "@/features/webhook/record-webhook-configuration.repo";
import type { RoutineLabelRepo } from "@/ee/routines/routine-label.repo";
import type { AutomationRuleLabelRepo } from "@/features/automation-rules/automation-rule-label.repo";
import type { RecordMemberRepo } from "@/features/user/record-member.repo";
import type { RecordRoleRepo } from "@/features/role/record-role.repo";
import type { RecordFilePurgeRepo } from "./record-file-purge.repo";
import type { DeletedRecordList, DeletedRecordSourceRepo } from "./deleted-record-source.repo";

export const CONFIGURATION_CONSUMER_PAGE = 200;

export type RecordRepoOwners = {
  widgets: RecordWidgetConfigurationRepo;
  views: RecordViewConfigurationRepo;
  personalizations: RecordPersonalizationRepo;
  trash: RecordTrashItemRepo;
  events: RecordEventLogRepo;
  webhooks: RecordWebhookConfigurationRepo;
  routines: RoutineLabelRepo;
  rules: AutomationRuleLabelRepo;
  members: RecordMemberRepo;
  roles: RecordRoleRepo;
  subscriptions: RecordSubscriptionConfigurationRepo;
  files: RecordFilePurgeRepo;
  deletedSources: DeletedRecordSourceRepo;
};

export type RecordDefinitionDeletion = {
  typeIds: string[];
  fieldIds: string[];
  relationIds: string[];
  channelTypeIds: string[];
};
export type ConfigurationConsumerCleanup =
  | { kind: "view" | "personalLayout"; id: string; state: DataViewState }
  | { kind: "detailLayout"; id: string; layout: RecordDetailLayout }
  | { kind: "widget"; id: string; measure: RecordMeasure }
  | { kind: "calendarWidget"; id: string; query: CalendarWidgetQuery }
  | { kind: "mapWidget"; id: string; query: MapWidgetQuery }
  | { kind: "trashWidget"; id: string }
  | { kind: "webhookSubscription"; subscription: RecordEventSubscriptionDefinition; paused: boolean };

export type RecordTrashItem = {
  id: string;
  typeId: string;
  targetId: string;
  label: string;
  batchId: string;
  deletedById: string | null;
  deletedAt: Date;
  expiresAt: Date;
  payload: Prisma.JsonValue;
};
export type RecordTrashItemInput = Omit<RecordTrashItem, "deletedAt" | "expiresAt" | "payload">;
type TrashedRecordLink = { id: string; relationId: string; source: RecordRef; target: RecordRef };
export type TrashReadOptions = { includeTrash?: boolean };
export type RecordRowsReadOptions = TrashReadOptions & { fieldIds?: string[] };

export type StoredRecord = CrmRecord & {
  values: RecordValue[];
  assignments: Array<{ userId: string; user?: RecordMember }>;
};
export type RecordActor = {
  id: string;
  status: string;
  role: {
    id: string;
    companyId: string;
    isSystemRole: boolean;
    permissions: Array<{ resource: string; action: Action }>;
  } | null;
};

export type StoredValueWrite = { ref: RecordRef; fieldId: string; result: CalculatedValue; revision: number };
export type StoredDependencyWrite = { ref: RecordRef; fieldId: string; sources: RecordRef[] };
export type RecordEventAppend = {
  ref: RecordRef;
  actorId: string | null;
  causeId: string;
  via?: EventVia | null;
  kind: string;
  payload: unknown;
  publish: boolean;
};

export type RecordPlacement = { afterRecordId?: string; beforeRecordId?: string };

export interface RecordRepo {
  getIdentitiesCompanyWide(ref: RecordRef): Promise<RecordIdentity[]>;
  hasRecordHistoryCompanyWide(ref: RecordRef): Promise<boolean>;
  getRecordIdentitiesCompanyWide(typeId: string, recordIds: string[]): Promise<Map<string, RecordIdentity[]>>;
  getIdentityChannelsCompanyWide(keys: Array<{ channelClass: string; value: string }>): Promise<RecordIdentity[]>;
  getIdentityProviderValueCompanyWide(id: string): Promise<{ provider: RecordIdentityProvider; value: string } | null>;
  getStagedIdentityChannelsCompanyWide(
    operationId: string,
    keys: Array<{ channelClass: string; value: string }>,
  ): Promise<RecordIdentity[]>;
  stageIdentityChannelsCompanyWide(operationId: string, identities: RecordIdentity[]): Promise<void>;
  getIdentityOwnersCompanyWide(
    keys: Array<{ channelClass: string; value: string }>,
    typeIds?: string[],
    options?: { access?: RecordAccessMap; limitPerKey?: number },
  ): Promise<
    Array<{
      channelClass: string;
      value: string;
      identityId: string;
      ref: RecordRef;
    }>
  >;
  setIdentityResolutionCompanyWide(
    identityId: string,
    input: Pick<RecordIdentityInput, "messagingId" | "displayName" | "profileUrl">,
  ): Promise<void>;
  setIdentities(ref: RecordRef, inputs: RecordIdentityInput[]): Promise<void>;
  getModel(): Promise<RecordModel>;
  searchRecords(request: RecordSearchRequest, model: RecordModel, access: RecordAccessMap): Promise<RecordSearchRow[]>;
  getViewStatesCompanyWide(
    typeIds: string[],
    afterKey?: string,
  ): Promise<Array<{ key: string; typeId: string; name: string | null; state: DataViewState; trashed: boolean }>>;
  getDetailLayoutsCompanyWide(
    typeIds: string[],
    afterId?: string,
  ): Promise<Array<{ id: string; typeId: string; layout: RecordDetailLayout }>>;
  getActivityWidgetQueriesCompanyWide(
    afterId?: string,
  ): Promise<Array<{ id: string; name: string; query: RecordActivityQuery; trashed: boolean }>>;
  getEventSubscriptionsCompanyWide(
    afterId?: string,
  ): Promise<Array<RecordEventSubscriptionDefinition & { label: string }>>;
  getWidgetMeasuresCompanyWide(
    afterId?: string,
  ): Promise<Array<{ id: string; name: string; measure: RecordMeasure; trashed: boolean }>>;
  getRecordWidgetQueriesCompanyWide(
    afterId?: string,
  ): Promise<
    Array<
      { id: string; name: string; trashed: boolean } & (
        | { kind: "calendar"; query: CalendarWidgetQuery }
        | { kind: "map"; query: MapWidgetQuery }
      )
    >
  >;
  getConfigurationDeletions(targets?: ConfigurationTarget[]): Promise<Map<string, ConfigurationDeletionRecord>>;
  getConfigurationTrashTargetIds(): Promise<Set<string>>;
  applyConsumerCleanups(
    cleanups: ConfigurationConsumerCleanup[],
    trash: { causeId: string; deletedById: string | null },
  ): Promise<{ pausedWebhookIds: string[] }>;
  getState(): Promise<RecordSchemaState | null>;
  getGrants(): Promise<RecordTypeGrant[]>;
  getDeletedLists(): Promise<DeletedRecordList[]>;
  getReadableSources(refs: RecordRef[], access: SavedValueAccess): Promise<RecordRef[]>;
  keepReadersOfDeletedRecords(typeIds: string[]): Promise<void>;
  countRecordsCompanyWide(typeIds: string[]): Promise<number>;
  countDefinitionDeletion(
    deletion: RecordDefinitionDeletion,
  ): Promise<NonNullable<NonNullable<ConfigurationPreview["deletion"]>["removed"]>>;
  deleteDefinitions(deletion: RecordDefinitionDeletion): Promise<void>;
  countReadableRecordsByType(access: RecordAccessMap): Promise<Array<{ typeId: string; count: number }>>;
  hasReadableRecord(typeId: string, scope: RecordReadScope, exceptIds?: string[]): Promise<boolean>;
  validRecordRolesCompanyWide(roleIds: string[]): Promise<boolean>;
  validateRelationshipCardinality(model: RecordModel): Promise<string[]>;
  saveModel(model: RecordModel, actorId: string, change?: RecordRevisionChange): Promise<void>;
  setGrants(typeId: string, grants: Array<{ roleId: string; actions: Action[] }>): Promise<void>;
  getRecordCompanyWide(ref: RecordRef, options?: TrashReadOptions): Promise<StoredRecord | null>;
  lockRecord(ref: RecordRef): Promise<void>;
  getRecordsCompanyWide(refs: RecordRef[], options?: RecordRowsReadOptions): Promise<StoredRecord[]>;
  getEmbeddedChildrenCompanyWide(
    typeId: string,
    parentRelationId: string,
    parentIds: string[],
    afterId: string | undefined,
    take: number,
  ): Promise<StoredRecord[]>;
  getRecordRefsCompanyWide(
    typeId: string,
    afterId?: string,
    take?: number,
    options?: TrashReadOptions,
  ): Promise<RecordRef[]>;
  query(
    query: RecordQuery,
    model: RecordModel,
    access: RecordAccessMap,
    memberScope?: RecordReadScope,
  ): Promise<{
    records: StoredRecord[];
    total: number;
    visibleFields: Map<string, Set<string>>;
    grouping?: RecordGroupingResult;
  }>;
  getVisibleFields(ref: RecordRef, model: RecordModel, access: RecordAccessMap): Promise<Set<string>>;
  getVisibleFieldsCompanyWide(
    refs: RecordRef[],
    model: RecordModel,
    access: RecordAccessMap,
  ): Promise<Map<string, Set<string>>>;
  relationshipSummaries(
    typeId: string,
    recordIds: string[],
    selections: RecordRelationshipSelection[],
    model: RecordModel,
    access: RecordAccessMap,
    options?: TrashReadOptions,
  ): Promise<Map<string, RecordRelationshipSummary[]>>;
  pathSummaries(
    typeId: string,
    recordIds: string[],
    selections: RecordPathSelection[],
    model: RecordModel,
    access: RecordAccessMap,
  ): Promise<Map<string, RecordPathSummary[]>>;
  measure(measure: RecordMeasure, model: RecordModel, access: RecordAccessMap): Promise<MeasureRow[]>;
  create(ref: RecordRef, assignedUserIds: string[]): Promise<void>;
  touch(ref: RecordRef): Promise<void>;
  placeRecord(ref: RecordRef, placement: RecordPlacement, groupFieldId: string | null): Promise<boolean>;
  delete(ref: RecordRef): Promise<void>;
  moveToTrash(ref: RecordRef, trashItemId: string): Promise<void>;
  addTrashItems(items: RecordTrashItemInput[]): Promise<void>;
  getRecordTrashItemsCompanyWide(
    selection: { ids: string[] } | { batchId: string } | { typeIds: string[] },
  ): Promise<RecordTrashItem[]>;
  getTrashedRecordRefsCompanyWide(trashItemIds: string[], take: number): Promise<RecordRef[]>;
  getTrashedLinksCompanyWide(refs: RecordRef[], take: number): Promise<TrashedRecordLink[]>;
  getTrashedParentCompanyWide(ref: RecordRef, relationId: string): Promise<RecordRef | null>;
  getTrashPurgedAlongCompanyWide(
    trashItemIds: string[],
    relationIds: string[],
  ): Promise<{ itemIds: string[]; refs: RecordRef[] }>;
  getTrashedSubListRowsCompanyWide(
    trashItemId: string,
    subLists: Array<{ typeId: string; relationId: string }>,
  ): Promise<Array<{ ref: RecordRef; parent: { ref: RecordRef; trashItemId: string | null } | null }>>;
  reassignTrashedRecordsCompanyWide(refs: RecordRef[], trashItemId: string): Promise<void>;
  restoreRecords(refs: RecordRef[]): Promise<void>;
  restoreLinks(links: Array<{ relationId: string; id: string }>): Promise<void>;
  dropTrashedLinks(links: Array<{ relationId: string; id: string }>): Promise<void>;
  removeTrashItems(ids: string[]): Promise<void>;
  purgeTrashItems(ids: string[]): Promise<RecordRef[]>;
  countTrashedRecordsCompanyWide(
    trashItemIds: string[],
    refs?: RecordRef[],
  ): Promise<{ records: Array<{ typeId: string; count: number }>; links: number }>;
  setAssignments(ref: RecordRef, userIds: string[]): Promise<void>;
  getMembersCompanyWide(userIds: string[]): Promise<RecordMember[]>;
  getRecordFilesCompanyWide(fileIds: string[]): Promise<RecordFileSummary[]>;
  setValue(ref: RecordRef, fieldId: string, result: CalculatedValue, revision: number): Promise<void>;
  setValues(values: StoredValueWrite[]): Promise<void>;
  setValueDependencies(ref: RecordRef, fieldId: string, sources: RecordRef[]): Promise<void>;
  setValueDependenciesMany(dependencies: StoredDependencyWrite[]): Promise<void>;
  getValueDependencies(ref: RecordRef, fieldId: string): Promise<RecordRef[]>;
  getValueDependenciesManyCompanyWide(
    refs: RecordRef[],
    fieldIds: string[],
  ): Promise<Array<{ ref: RecordRef; fieldId: string; sources: RecordRef[] }>>;
  getRecordDependenciesCompanyWide(ref: RecordRef): Promise<Array<{ fieldId: string; sources: RecordRef[] }>>;
  getRecordDependenciesManyCompanyWide(
    refs: RecordRef[],
  ): Promise<Array<{ ref: RecordRef; dependencies: Array<{ fieldId: string; sources: RecordRef[] }> }>>;
  getLinksCompanyWide(
    ref: RecordRef,
    take?: number,
  ): Promise<Array<{ relationId: string; source: RecordRef; target: RecordRef }>>;
  getLinksCompanyWidePage(
    ref: RecordRef,
    after: { id: string; relationId: string } | undefined,
    take: number,
  ): Promise<
    Array<{
      id: string;
      relationId: string;
      source: RecordRef;
      target: RecordRef;
    }>
  >;
  getPendingDeletionRef(operationId: string): Promise<{ ref: RecordRef; root: string } | null>;
  queueDeletionRef(operationId: string, ref: RecordRef, root: string): Promise<void>;
  completeDeletionRef(operationId: string, ref: RecordRef): Promise<void>;
  getStagedDeletionStatus(
    operationId: string,
    revision: number,
  ): Promise<{
    recordCount: number;
    linkCount: number;
    affectedCount: number;
    affectedTypeIds: string[];
    restricted: boolean;
    impactHash: string;
  }>;
  validateStagedDeletionAccess(operationId: string, access: RecordAccessMap): Promise<boolean>;
  getOutgoingLinksCompanyWide(
    typeId: string,
    recordIds: string[],
    take: number,
  ): Promise<Array<{ relationId: string; source: RecordRef; target: RecordRef }>>;
  linkedRecordsCompanyWide(
    ref: RecordRef,
    relationId: string,
    direction: "outgoing" | "incoming",
    take?: number,
  ): Promise<RecordRef[]>;
  linkedRecordsManyCompanyWide(
    refs: RecordRef[],
    relationId: string,
    direction: "outgoing" | "incoming",
    take?: number,
  ): Promise<Array<{ ref: RecordRef; linked: RecordRef[] }>>;
  link(relationId: string, source: RecordRef, target: RecordRef): Promise<void>;
  unlink(relationId: string, source: RecordRef, target: RecordRef): Promise<void>;
  receipt(key: string, userId: string): Promise<{ requestHash: string; result: Prisma.JsonValue } | null>;
  saveReceipt(key: string, userId: string, hash: string, result: unknown): Promise<void>;
  appendEvent(
    ref: RecordRef,
    actorId: string | null,
    causeId: string,
    kind: string,
    payload: unknown,
    beforeDeletion?: boolean,
    publish?: boolean,
    via?: EventVia | null,
  ): Promise<void>;
  appendEvents(events: RecordEventAppend[]): Promise<void>;
  createOperation(request: {
    id: string;
    userId: string;
    kind: string;
    expectedRevision: number;
    request: unknown;
    stagedSchema?: RecordModel;
  }): Promise<RecordOperation>;
  getOperation(id: string): Promise<RecordOperation | null>;
  updateOperation(id: string, data: RecordOperationUpdate): Promise<void>;
  stageRow(operationId: string, kind: string, key: string, payload: unknown): Promise<void>;
  getStageRows(operationId: string, kind: string): Promise<Array<{ key: string; payload: Prisma.JsonValue }>>;
  getStageRowsPage(
    operationId: string,
    kind: string,
    afterKey: string | undefined,
    take: number,
  ): Promise<Array<{ key: string; payload: Prisma.JsonValue }>>;
  getStageRow(operationId: string, kind: string, key: string): Promise<Prisma.JsonValue | null>;
  getStageRowsByPrefix(
    operationId: string,
    kind: string,
    prefix: string,
  ): Promise<Array<{ key: string; payload: Prisma.JsonValue }>>;
  stageRows(operationId: string, kind: string, rows: Array<{ key: string; payload: unknown }>): Promise<void>;
  getStageRowsByKeys(
    operationId: string,
    kind: string,
    keys: string[],
  ): Promise<Array<{ key: string; payload: Prisma.JsonValue }>>;
  getStageRecordRefsCompanyWide(
    operationId: string,
    typeId: string,
    afterId?: string,
    take?: number,
    options?: TrashReadOptions,
  ): Promise<RecordRef[]>;
  linkedStageRecordsCompanyWide(
    operationId: string,
    ref: RecordRef,
    relationId: string,
    direction: "outgoing" | "incoming",
    take?: number,
  ): Promise<RecordRef[]>;
  linkedStageRecordsManyCompanyWide(
    operationId: string,
    refs: RecordRef[],
    relationId: string,
    direction: "outgoing" | "incoming",
    take?: number,
  ): Promise<Array<{ ref: RecordRef; linked: RecordRef[] }>>;
  publishStage(operationId: string, revision: number): Promise<void>;
  clearOperationLock(id: string): Promise<void>;
  failOperationUnscoped(input: { companyId: string; userId: string; operationId: string }): Promise<void>;
}
