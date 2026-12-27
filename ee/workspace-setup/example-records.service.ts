import type { RecordSuggestionSignals } from "@/ee/agent-chat/record-suggestion-signals";
import type { RecordAccess, RecordAccessPolicy } from "@/features/records/record-access";
import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { RecordRepo, StoredRecord } from "@/features/records/record.repo";
import type { RecordWriteService } from "@/features/records/record-write.service";
import type { ExampleRecordLink, ExampleRecordRepo } from "./example-record.repo";
import type { ExampleRecordsNotice } from "./example-record.schema";
import type { WorkspaceSetupRepo } from "./workspace-setup.repo";

import { recordReferenceKey } from "@/features/records/record-reference-key";
import { linksPartToParent, removableExamples } from "./removable-examples";

type LiveExamples = { all: RecordRef[]; rows: StoredRecord[]; model: RecordModel; policy: RecordAccess };

const refOf = (row: StoredRecord): RecordRef => ({ typeId: row.typeId, recordId: row.id });

export class ExampleRecordsService {
  constructor(
    private setups: Pick<WorkspaceSetupRepo, "findExampleRecords">,
    private records: Pick<RecordRepo, "getModel" | "getRecordsCompanyWide">,
    private policy: RecordAccessPolicy,
    private examples: ExampleRecordRepo,
    private signals: Pick<RecordSuggestionSignals, "read">,
    private writer: Pick<RecordWriteService, "planDeletion">,
  ) {}

  async notice(): Promise<ExampleRecordsNotice | null> {
    const live = await this.live();
    if (!live) return null;
    const { ownRecords } = await this.signals.read();
    return { removable: ownRecords ? (await this.removable(live)).length : 0 };
  }

  async removal() {
    const live = await this.live();
    const rows = live ? await this.removable(live) : [];
    if (!live || !rows.length) return null;
    const targets = rows.map((row) => ({ ref: refOf(row), expectedVersion: row.version }));
    const plan = await this.writer.planDeletion({ action: "deleteMany", targets }, live.model, live.policy);
    return { expectedRevision: live.model.revision, targets, expectedImpactHash: plan.impactHash };
  }

  private async live(): Promise<LiveExamples | null> {
    const all = await this.setups.findExampleRecords();
    if (!all.length) return null;
    const rows = await this.records.getRecordsCompanyWide(all, { fieldIds: [] });
    if (!rows.length) return null;
    const [model, policy] = await Promise.all([this.records.getModel(), this.policy.load()]);
    return policy.actor ? { all, rows, model, policy } : null;
  }

  private async removable({ all, rows, model, policy }: LiveExamples): Promise<StoredRecord[]> {
    const permitted: StoredRecord[] = [];
    for (const row of rows)
      if (policy.allowed(row.typeId, "delete") && (await policy.canRead(row))) permitted.push(row);
    if (!permitted.length) return [];

    const { links, partOf, parts } = await this.withParts(rows.map(refOf), model);
    const live = [...rows.map(refOf), ...parts];
    const [history, inConversations] = await Promise.all([
      this.examples.findChangesCompanyWide([...all, ...parts]),
      this.examples.findRefsInConversationsCompanyWide(live),
    ]);
    const removable = new Set(
      removableExamples({
        examples: all,
        removable: permitted.map(refOf),
        partOf,
        links,
        history,
        inConversations,
        model,
      }).map(recordReferenceKey),
    );
    return permitted.filter((row) => removable.has(recordReferenceKey(refOf(row))));
  }

  private async withParts(examples: RecordRef[], model: RecordModel) {
    const exampleOf = new Map(examples.map((ref) => [recordReferenceKey(ref), recordReferenceKey(ref)]));
    const partOf = new Map<string, string>();
    const parts: RecordRef[] = [];
    const links: ExampleRecordLink[] = [];
    let level = examples;
    while (level.length) {
      const found = await this.examples.findLinksCompanyWide(level);
      links.push(...found);
      level = [];
      for (const link of found) {
        const key = recordReferenceKey(link.source);
        const example = exampleOf.get(recordReferenceKey(link.target));
        if (!example || exampleOf.has(key) || !linksPartToParent(link, model)) continue;
        exampleOf.set(key, example);
        partOf.set(key, example);
        parts.push(link.source);
        level.push(link.source);
      }
    }
    return { links, partOf, parts };
  }
}
