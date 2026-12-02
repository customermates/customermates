import { describe, expect, it, vi } from "vitest";

import { mergeSplitEmailThreads } from "../merge-split-email-threads";

describe("merging split email threads", () => {
  it("moves the CRM links of each split thread before merging it into its conversation", async () => {
    const calls: string[] = [];
    const ingest = {
      findSplitEmailThreadsUnscoped: vi.fn().mockResolvedValue([
        { sourceId: "split-1", targetId: "original" },
        { sourceId: "split-2", targetId: "original" },
      ]),
      mergeEmailThreadUnscoped: vi.fn(({ sourceId }: { sourceId: string }) => {
        calls.push(`merge ${sourceId}`);
        return Promise.resolve(sourceId === "split-1");
      }),
    };
    const links = {
      moveThreadRecordLinksUnscoped: vi.fn(({ fromThreadId }: { fromThreadId: string }) => {
        calls.push(`links ${fromThreadId}`);
        return Promise.resolve();
      }),
    };

    const merged = await mergeSplitEmailThreads(ingest as never, links as never, {
      companyId: "company",
      connectedAccountId: "account",
    });

    expect(merged).toBe(1);
    expect(calls).toEqual(["links split-1", "merge split-1", "links split-2", "merge split-2"]);
    expect(links.moveThreadRecordLinksUnscoped).toHaveBeenCalledWith({
      companyId: "company",
      fromThreadId: "split-1",
      toThreadId: "original",
    });
  });
});
