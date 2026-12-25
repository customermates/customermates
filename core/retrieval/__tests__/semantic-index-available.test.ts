import { describe, expect, it, vi } from "vitest";

import { semanticIndexAvailable } from "../semantic-index-available";

describe("semanticIndexAvailable", () => {
  it("asks the database once for each table", async () => {
    const database = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ available: true }])
        .mockResolvedValueOnce([{ available: false }]),
    };

    const answers = await Promise.all([
      semanticIndexAvailable(database, "WikiPageSection"),
      semanticIndexAvailable(database, "WikiPageSection"),
      semanticIndexAvailable(database, "DocsSection"),
    ]);

    expect(answers).toEqual([true, true, false]);
    expect(await semanticIndexAvailable(database, "DocsSection")).toBe(false);
    expect(database.$queryRaw).toHaveBeenCalledTimes(2);
    expect(database.$queryRaw.mock.calls.map(([query]) => (query as { values: unknown[] }).values)).toEqual([
      ["WikiPageSection"],
      ["DocsSection"],
    ]);
  });

  it("asks again after the database did not answer", async () => {
    const database = {
      $queryRaw: vi
        .fn()
        .mockRejectedValueOnce(new Error("connection lost"))
        .mockResolvedValueOnce([{ available: true }]),
    };

    await expect(semanticIndexAvailable(database, "RecordFileChunk")).rejects.toThrow("connection lost");
    expect(await semanticIndexAvailable(database, "RecordFileChunk")).toBe(true);
  });
});
