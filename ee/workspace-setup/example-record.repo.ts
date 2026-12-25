import type { RecordEventKind } from "@/features/records/record-event.schema";
import type { RecordRef } from "@/features/records/record-model.schema";

export type ExampleRecordLink = { relationId: string; source: RecordRef; target: RecordRef };

export type ExampleRecordChange = {
  ref: RecordRef;
  kind: Extract<RecordEventKind, "record.created" | "record.updated" | "record.deleted" | "record.restored">;
  causeId: string | null;
  automatic: boolean;
  changedFieldIds: string[];
  assignmentsChanged: boolean;
  identitiesChanged: boolean;
  links: ExampleRecordLink[];
};

export abstract class ExampleRecordRepo {
  abstract findLinksCompanyWide(refs: RecordRef[]): Promise<ExampleRecordLink[]>;
  abstract findChangesCompanyWide(refs: RecordRef[]): Promise<ExampleRecordChange[]>;
  abstract findRefsInConversationsCompanyWide(refs: RecordRef[]): Promise<RecordRef[]>;
}
