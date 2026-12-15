import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { listBaseFiles } from "./review-base";
import { REPO_ROOT } from "./walk";

const MIGRATIONS = join("prisma", "migrations");
const TIMESTAMP_PREFIX = /^(\d{14})_/;

const SHARED_TIMESTAMP_EXCEPTIONS: Record<string, string> = {
  "20260427000000": "two migrations merged before the rule; renaming an applied migration changes its recorded name",
  "20261106120000": "two migrations merged before the rule; renaming an applied migration changes its recorded name",
  "20261116120000": "two migrations merged before the rule; renaming an applied migration changes its recorded name",
  "20261117120000": "two migrations merged before the rule; renaming an applied migration changes its recorded name",
};

function folders(names: readonly string[]): string[] {
  return names.filter((name) => TIMESTAMP_PREFIX.test(name)).sort();
}

function sharedTimestamps(names: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of folders(names)) {
    const prefix = TIMESTAMP_PREFIX.exec(name)![1];
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  return [...counts].filter(([, count]) => count > 1).map(([prefix]) => prefix);
}

function foldersBeforeBase(current: readonly string[], base: readonly string[]): string[] {
  const known = new Set(base);
  const latestBase = folders(base).at(-1) ?? "";
  return folders(current).filter((name) => !known.has(name) && name < latestBase);
}

const currentFolders = readdirSync(join(REPO_ROOT, MIGRATIONS), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

describe("migration order", () => {
  it("recognizes a shared timestamp and a folder that sorts before the base", () => {
    expect(sharedTimestamps(["20260101000000_a", "20260101000000_b", "20260102000000_c"])).toEqual(["20260101000000"]);
    expect(foldersBeforeBase(["20260101000000_old", "20260103000000_new"], ["20260102000000_base"])).toEqual([
      "20260101000000_old",
    ]);
  });

  it("gives every migration folder its own timestamp", () => {
    const shared = sharedTimestamps(currentFolders);
    const unexpected = shared.filter((prefix) => !(prefix in SHARED_TIMESTAMP_EXCEPTIONS));
    const stale = Object.keys(SHARED_TIMESTAMP_EXCEPTIONS).filter((prefix) => !shared.includes(prefix));

    expect(unexpected, "two migration folders share a timestamp, so their order rests on the folder name").toEqual([]);
    expect(stale, "the exception list only shrinks: remove timestamps that are no longer shared").toEqual([]);
  });

  it("sorts every new migration folder after every folder on the review base", () => {
    const base = listBaseFiles(MIGRATIONS).map((path) => path.slice(MIGRATIONS.length + 1).split("/")[0]);

    expect(
      foldersBeforeBase(currentFolders, base),
      "a fresh database applies migrations in name order while production applied them in merge order; give the folder a current timestamp",
    ).toEqual([]);
  });
});
