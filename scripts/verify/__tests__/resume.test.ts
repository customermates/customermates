import { describe, expect, it } from "vitest";

import { expectedShards, shardIndices } from "../lib/e2e-results.mjs";
import { failFastOrder, mergePassedShards, missingShards, resumeProblem, resumeShardIndex } from "../lib/resume.mjs";

describe("resuming the full tier's browsers on the VMs", () => {
  it("counts a shard as passed only when Playwright exited 0 and nothing made it incomplete", () => {
    const summary = {
      targets: [
        {
          target: "cloud-webkit",
          shardResults: [
            { shard: 1, code: 0, problems: [] },
            { shard: 2, code: 1, problems: [] },
            { shard: 3, code: 0, problems: ["2 interrupted test(s)"] },
            { shard: 4, code: null, problems: ["not run: cloud-webkit shard 2 failed first (--fail-fast)"] },
          ],
        },
      ],
    };
    const passed = mergePassedShards({ "cloud-chromium": [1, 2, 3, 4] }, [summary]);
    expect(passed).toEqual({ "cloud-chromium": [1, 2, 3, 4], "cloud-webkit": [1] });
    expect(mergePassedShards(passed, [{ targets: [{ target: "cloud-webkit", shardResults: [{ shard: 3, code: 0 }] }] }])).toEqual({
      "cloud-chromium": [1, 2, 3, 4],
      "cloud-webkit": [1, 3],
    });
  });

  it("reruns only the shards without a pass, one --shard-index for each offload group", () => {
    const passed = { "cloud-chromium": [1, 2, 3, 4], "cloud-webkit": [1, 3], "cloud-mobile": [1, 2] };
    const missing = missingShards(passed, ["cloud-chromium", "cloud-firefox", "cloud-webkit", "cloud-mobile"], 4);
    expect(missing).toEqual({ "cloud-firefox": [1, 2, 3, 4], "cloud-webkit": [2, 4], "cloud-mobile": [3, 4] });
    expect(resumeShardIndex(missing, ["cloud-webkit", "cloud-mobile"], 4)).toBe("2,3,4");
    expect(resumeShardIndex(missing, ["cloud-firefox", "cloud-webkit"], 4)).toBe("");
    expect(shardIndices("2,3,4")).toEqual([2, 3, 4]);
    expect(expectedShards({ targets: ["cloud-webkit"], shards: 4, shardIndex: "2,4" })).toEqual([
      { target: "cloud-webkit", shard: 2 },
      { target: "cloud-webkit", shard: 4 },
    ]);
  });

  it("refuses to resume across changed sources or another shard count", () => {
    expect(resumeProblem(null, { state: "s", shards: 4, runId: "full-1" })).toContain("no browser state");
    expect(resumeProblem({ state: "old", shards: 4 }, { state: "new", shards: 4, runId: "full-1" })).toContain("sources changed");
    expect(resumeProblem({ state: "s", shards: 4 }, { state: "s", shards: 6, runId: "full-1" })).toContain("--shards 4");
    expect(resumeProblem({ state: "s", shards: 4 }, { state: "s", shards: 4, runId: "full-1" })).toBeNull();
  });

  it("runs both Chromium targets before Firefox, WebKit and mobile", () => {
    expect(
      failFastOrder([
        ["cloud-chromium", "cloud-firefox", "cloud-webkit", "cloud-mobile"],
        ["self-hosted-chromium"],
      ]),
    ).toEqual([["self-hosted-chromium"], ["cloud-chromium", "cloud-firefox", "cloud-webkit", "cloud-mobile"]]);
  });
});
