import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { safeErrorPath } from "@/core/observability/error-report";

import { REPO_ROOT, walkFiles } from "./walk";

const APP_ROOT = join(REPO_ROOT, "app");
const TOKEN = "q7RkSyntheticToken";

function addressOf(file: string): string {
  const folders = relative(APP_ROOT, file).split(sep).slice(0, -1);
  const visible = folders.filter((folder) => folder !== "[locale]" && !/^\(.*\)$/.test(folder));
  return `/${visible.join("/").replace("[token]", TOKEN)}`;
}

const addresses = walkFiles(APP_ROOT, (path) => path.includes("[token]") && /(?:page\.tsx|route\.ts)$/.test(path)).map(
  addressOf,
);

describe("addresses with a token in error reports", () => {
  it("reads the routes from the app folder", () => {
    expect(addresses).toContain(`/book/manage/${TOKEN}`);
    expect(addresses).toContain(`/api/hooks/${TOKEN}`);
  });

  it.each(addresses)("shortens %s", (address) => {
    expect(safeErrorPath(address)).not.toContain(TOKEN);
  });
});
