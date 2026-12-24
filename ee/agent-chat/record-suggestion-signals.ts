import type { RecordRepo } from "@/features/records/record.repo";
import type { RecordAccess, RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { WorkspaceSetupRepo } from "@/ee/workspace-setup/workspace-setup.repo";
import type { AgentDataCounts, ContactsStep } from "./agent-chat.schema";

import { UserAccessor } from "@/core/base/user-accessor";
import { recordChannelsTypeIds } from "@/features/records/record-channels";
import { compareRecordKey } from "@/features/records/record-json";
import { RecordQuerySchema } from "@/features/records/record-query.schema";

type RecordSignals = Pick<AgentDataCounts, "records" | "ownRecords">;

export class RecordSuggestionSignals extends UserAccessor {
  constructor(
    private records: RecordRepo,
    private policy: RecordAccessPolicy,
    private setups: Pick<WorkspaceSetupRepo, "findCurrent">,
  ) {
    super();
  }

  async read(): Promise<RecordSignals> {
    const { model, policy, examples } = await this.load();
    if (!policy.actor) return { records: false, ownRecords: false };
    let records = false;
    for (const type of model.types) {
      if (type.archived || type.embedded || !policy.canReadType(type.id)) continue;
      const found = await this.recordsIn(type.id, model, policy, examples);
      if (found.ownRecords) return found;
      records ||= found.records;
    }
    return { records, ownRecords: false };
  }

  async contactsStep(): Promise<ContactsStep | null> {
    const { model, policy, examples } = await this.load();
    if (!policy.actor) return null;
    const withContactDetails = new Set(recordChannelsTypeIds(model));
    const [list] = model.types
      .filter(
        (type) =>
          !type.embedded &&
          type.navigationVisible &&
          withContactDetails.has(type.id) &&
          policy.canReadType(type.id) &&
          policy.allowed(type.id, "create"),
      )
      .sort((a, b) => a.position - b.position || compareRecordKey(a.id, b.id));
    if (!list) return null;
    const { ownRecords } = await this.recordsIn(list.id, model, policy, examples);
    return { typeId: list.id, added: ownRecords };
  }

  private async load() {
    const [model, policy, setup] = await Promise.all([
      this.records.getModel(),
      this.policy.load(),
      this.setups.findCurrent(),
    ]);
    return { model, policy, examples: setup?.created.sampleRecords ?? [] };
  }

  private async recordsIn(
    typeId: string,
    model: RecordModel,
    policy: RecordAccess,
    examples: RecordRef[],
  ): Promise<RecordSignals> {
    const exampleIds = new Set(examples.filter((ref) => ref.typeId === typeId).map((ref) => ref.recordId));
    const found = await this.records.query(
      RecordQuerySchema.parse({ typeId, fields: [], pageSize: exampleIds.size + 1 }),
      model,
      policy.access(model.types.filter((type) => !type.archived).map((type) => type.id)),
      policy.memberScope,
    );
    return { records: found.total > 0, ownRecords: found.records.some((record) => !exampleIds.has(record.id)) };
  }
}
