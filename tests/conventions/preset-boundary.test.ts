import { describe, expect, it } from "vitest";

import { referencesTo } from "./module-graph";
import { APPLICATION_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles } from "./walk";

const PRESET_MODULE = /(^|\/)(crm-preset|crm-preset-options|workspace-record-preset)$/;
const PRESET_FILES = [
  "features/records/crm-preset.ts",
  "features/records/crm-preset-options.ts",
  "features/records/workspace-record-preset.ts",
];

describe("starter preset boundary", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("keeps the starter preset out of registration and runtime code; only seeds, tests and e2e helpers build data with it", () => {
    const files = repoFiles(APPLICATION_DIRECTORIES, /\.tsx?$/).filter((file) => !isTestPath(file));
    const found = referencesTo(PRESET_MODULE, files);
    const inside = found.filter(({ file }) => PRESET_FILES.includes(file));
    const outside = found.filter(({ file }) => !PRESET_FILES.includes(file));

    expect(files).toEqual(expect.arrayContaining(PRESET_FILES));
    expect(inside).not.toEqual([]);
    expect(outside.map(({ file, line, specifier }) => `${file}:${line} imports ${specifier}`)).toEqual([]);
  });
});
