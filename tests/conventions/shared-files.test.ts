import { describe, expect, it } from "vitest";

import { readList, unrecordedChanges } from "../../scripts/shared/files.mjs";

import { REPO_ROOT } from "./walk";

const WHAT_TO_DO =
  "is kept equal in several repositories. A change for all of them: record it with node scripts/shared/files.mjs record, then take it over there. A change for this product alone: move it into a file of its own.";

describe("files that are kept equal in several repositories", () => {
  it("still have the content these repositories agreed on", () => {
    const changed = unrecordedChanges(REPO_ROOT).map((path) => `${path} ${WHAT_TO_DO}`);
    expect(Object.keys(readList(REPO_ROOT)).length).toBeGreaterThan(0);
    expect(changed, changed.join("\n")).toEqual([]);
  });
});
