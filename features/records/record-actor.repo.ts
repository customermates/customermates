import type { RecordActor } from "./record.repo";

export abstract class RecordActorRepo {
  abstract getCurrentRecordActorCompanyWide(): Promise<RecordActor | null>;
  abstract findRecordAssigneesCompanyWide(ids: string[]): Promise<string[]>;
}
