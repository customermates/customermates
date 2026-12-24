import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordAccess, RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordReadScope } from "@/features/records/record-query.schema";
import type { WorkspaceSetupRepo } from "@/ee/workspace-setup/workspace-setup.repo";
import type { AgentDataCounts, ContactsStep } from "./agent-chat.schema";

import { UserAccessor } from "@/core/base/user-accessor";
import { recordChannelsTypeIds } from "@/features/records/record-channels";
import { recordInvariant } from "@/features/records/record-invariant";
import { compareRecordKey } from "@/features/records/record-json";

type RecordSignals = Pick<AgentDataCounts, "records" | "ownRecords">;

function readScopeOf(policy: RecordAccess, typeId: string): RecordReadScope {
  return recordInvariant(policy.access([typeId]).get(typeId));
}

export class RecordSuggestionSignals extends UserAccessor {
  constructor(
    private records: Pick<RecordRepo, "getModel" | "hasReadableRecord">,
    private policy: RecordAccessPolicy,
    private setups: Pick<WorkspaceSetupRepo, "findExampleRecords">,
  ) {
    super();
  }

  async read(): Promise<RecordSignals> {
    const { model, policy, exampleIdsIn } = await this.load();
    if (!policy.actor) return { records: false, ownRecords: false };
    let records = false;
    for (const type of model.types) {
      if (type.archived || type.embedded || !policy.canReadType(type.id)) continue;
      const scope = readScopeOf(policy, type.id);
      const exampleIds = exampleIdsIn(type.id);
      if (await this.records.hasReadableRecord(type.id, scope, exampleIds)) return { records: true, ownRecords: true };
      if (!records && exampleIds.length) records = await this.records.hasReadableRecord(type.id, scope);
    }
    return { records, ownRecords: false };
  }

  async contactsStep(): Promise<ContactsStep | null> {
    const { model, policy, exampleIdsIn } = await this.load();
    if (!policy.actor) return null;
    const withContactDetails = new Set(recordChannelsTypeIds(model));
    const [list] = model.types
      .filter(
        (type) =>
          !type.embedded &&
          type.navigationVisible &&
          withContactDetails.has(type.id) &&
          policy.readScope(type.id) === "all" &&
          policy.allowed(type.id, "create"),
      )
      .sort((a, b) => a.position - b.position || compareRecordKey(a.id, b.id));
    if (!list) return null;
    const added = await this.records.hasReadableRecord(list.id, readScopeOf(policy, list.id), exampleIdsIn(list.id));
    return { typeId: list.id, added };
  }

  private async load() {
    const [model, policy, examples] = await Promise.all([
      this.records.getModel(),
      this.policy.load(),
      this.setups.findExampleRecords(),
    ]);
    const exampleIdsIn = (typeId: string) =>
      examples.filter((ref) => ref.typeId === typeId).map(({ recordId }) => recordId);
    return { model, policy, exampleIdsIn };
  }
}
