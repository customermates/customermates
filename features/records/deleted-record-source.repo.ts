import type { RecordRef } from "./record-model.schema";

export type DeletedRecordList = { typeId: string; readAllRoleIds: string[]; readOwnRoleIds: string[] };

export type DeletedRecordSelection = { typeIds: string[] } | { trashItemIds: string[] } | { ref: RecordRef };

export abstract class DeletedRecordSourceRepo {
  abstract getDeletedListsCompanyWide(companyId: string): Promise<DeletedRecordList[]>;
  abstract keepListReadersCompanyWide(companyId: string, typeIds: string[]): Promise<void>;
  abstract keepRecordReadersCompanyWide(companyId: string, selection: DeletedRecordSelection): Promise<void>;
}
