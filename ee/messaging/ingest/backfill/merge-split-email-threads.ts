import type { MoveThreadRecordLinksRepo } from "../../thread-records/move-thread-record-links.repo";
import type { MessagingIngestRepo } from "../messaging-ingest.repo";

export async function mergeSplitEmailThreads(
  ingest: MessagingIngestRepo,
  links: MoveThreadRecordLinksRepo,
  scope: { companyId: string; connectedAccountId: string },
): Promise<number> {
  const splits = await ingest.findSplitEmailThreadsUnscoped(scope);
  let merged = 0;
  for (const { sourceId, targetId } of splits) {
    await links.moveThreadRecordLinksUnscoped({
      companyId: scope.companyId,
      fromThreadId: sourceId,
      toThreadId: targetId,
    });
    if (await ingest.mergeEmailThreadUnscoped({ companyId: scope.companyId, sourceId, targetId })) merged += 1;
  }
  return merged;
}
