import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/shared/files.mjs");
const AUTHOR = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];

let folder: string;
let first: string;
let second: string;

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");
const write = (root: string, path: string, text: string) => writeFileSync(join(root, path), text);

function commit(root: string) {
  execFileSync("git", ["-C", root, "add", "--all"]);
  execFileSync("git", ["-C", root, ...AUTHOR, "commit", "--quiet", "--message", "state"]);
}

function repository(name: string, files: Record<string, string>) {
  const root = join(folder, name);
  execFileSync("git", ["init", "--quiet", "--initial-branch", "main", root]);
  for (const [path, text] of Object.entries(files)) write(root, path, text);
  commit(root);
  return root;
}

function run(root: string, command: "record" | "status" | "take", ...paths: string[]) {
  const other = ["--other", root === first ? second : first, "--ref", "main"];
  const { status, stdout, stderr } = spawnSync(
    "node",
    [SCRIPT, command, ...(command === "record" ? [] : other), ...paths],
    { cwd: root, encoding: "utf8" },
  );
  return { status, text: `${stdout}${stderr}`.trim() };
}

function change(root: string, path: string, text: string) {
  write(root, path, text);
  run(root, "record");
  commit(root);
}

describe("files that are kept equal in several repositories", () => {
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "shared-files-"));
    first = repository("first", { "a.ts": "1", "b.ts": "1", "own.ts": "first" });
    second = repository("second", { "a.ts": "1", "own.ts": "second" });
    run(first, "record", "a.ts", "b.ts");
    commit(first);
    run(second, "take");
    commit(second);
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("start with the same content and the same list on both sides", () => {
    expect(read(second, "b.ts")).toBe("1");
    expect(read(second, "shared-files.json")).toBe(read(first, "shared-files.json"));
    for (const root of [first, second]) expect(run(root, "status")).toEqual({ status: 0, text: "2 shared files, 0 open" });
  });

  it("show a change, and on both sides who has the new state", () => {
    write(first, "a.ts", "2");
    expect(run(first, "status")).toEqual({ status: 1, text: "not recorded\ta.ts\n2 shared files, 1 open" });

    change(first, "a.ts", "2");
    expect(run(first, "status")).toEqual({ status: 1, text: "changed here\ta.ts\n2 shared files, 1 open" });
    expect(run(second, "status")).toEqual({ status: 1, text: "changed there\ta.ts\n2 shared files, 1 open" });
  });

  it("take over the new state and never the old one", () => {
    change(first, "a.ts", "2");
    expect(run(first, "take")).toEqual({ status: 0, text: "" });
    expect(run(first, "take", "a.ts")).toMatchObject({ status: 1, text: expect.stringContaining("a.ts is changed here") });
    expect(read(first, "a.ts")).toBe("2");

    expect(run(second, "take")).toEqual({ status: 0, text: "taken\ta.ts" });
    expect(read(second, "a.ts")).toBe("2");
    commit(second);
    expect(run(first, "status").status).toBe(0);
  });

  it("are joined by hand when both sides changed", () => {
    change(first, "a.ts", "2");
    change(second, "a.ts", "3");
    expect(run(second, "status").text).toContain("changed on both sides\ta.ts");
    expect(run(second, "take", "a.ts")).toMatchObject({ status: 1, text: expect.stringContaining("by hand") });
    expect(read(second, "a.ts")).toBe("3");
  });

  it("are not written over work that is not recorded yet", () => {
    change(first, "b.ts", "2");
    write(second, "b.ts", "work");
    expect(run(second, "take")).toMatchObject({ status: 1, text: expect.stringContaining("not recorded") });
    expect(read(second, "b.ts")).toBe("work");
  });

  it("are not written over a file that Git leaves out", () => {
    run(first, "record", "own.ts");
    commit(first);
    execFileSync("git", ["-C", second, "rm", "--quiet", "--cached", "own.ts"]);
    write(second, ".gitignore", "own.ts\n");
    commit(second);
    expect(run(second, "take", "own.ts")).toMatchObject({ status: 1, text: expect.stringContaining("not committed") });
    expect(read(second, "own.ts")).toBe("second");
  });

  it("have one list for the whole repository, wherever the script starts and however it is reached", () => {
    write(first, "a.ts", "2");
    mkdirSync(join(first, "part"));
    const link = join(folder, "files.mjs");
    symlinkSync(SCRIPT, link);
    execFileSync("node", [link, "record"], { cwd: join(first, "part") });
    expect(existsSync(join(first, "part", "shared-files.json"))).toBe(false);
    commit(first);
    expect(run(second, "status").text).toContain("changed there\ta.ts");
  });

  it("are not recorded under a name that does not exist", () => {
    expect(run(first, "record", "typo.ts")).toMatchObject({ status: 1, text: expect.stringContaining("no typo.ts") });
  });

  it.each([
    ["../outside.ts", "not written from the root"],
    ["./a.ts", "not written from the root"],
    ["part", "a folder or a link"],
    ["link.ts", "a folder or a link"],
  ])("are files of the repository itself, so %s is not recorded", (path, reason) => {
    write(folder, "outside.ts", "1");
    mkdirSync(join(first, "part"));
    symlinkSync("own.ts", join(first, "link.ts"));
    const before = read(first, "shared-files.json");

    expect(run(first, "record", path)).toMatchObject({ status: 1, text: expect.stringContaining(`${path} is ${reason}`) });
    expect(read(first, "shared-files.json")).toBe(before);
  });

  it("are not written outside the repository or through a link", () => {
    change(first, "b.ts", "2");
    rmSync(join(second, "b.ts"));
    symlinkSync("own.ts", join(second, "b.ts"));
    expect(run(second, "take")).toMatchObject({ status: 1, text: expect.stringContaining("b.ts is a folder or a link") });
    expect(read(second, "own.ts")).toBe("second");

    write(first, "shared-files.json", JSON.stringify({ "../outside.ts": "f".repeat(64) }));
    commit(first);
    expect(run(second, "take")).toMatchObject({ status: 1, text: expect.stringContaining("not written from the root") });
  });

  it("replace a file of the same name only when it is named", () => {
    run(first, "record", "own.ts");
    commit(first);
    expect(run(second, "take").text).toContain("left alone\town.ts");
    expect(read(second, "own.ts")).toBe("second");

    expect(run(second, "take", "own.ts")).toEqual({ status: 0, text: "taken\town.ts" });
    expect(read(second, "own.ts")).toBe("first");
  });

  it("do not come back after they left the list", () => {
    rmSync(join(first, "b.ts"));
    run(first, "record");
    commit(first);
    expect(run(first, "status").text).toContain("off the list here\tb.ts");
    expect(run(second, "status").text).toContain("off the list there\tb.ts");
    expect(run(first, "take")).toEqual({ status: 0, text: "" });
    expect(existsSync(join(first, "b.ts"))).toBe(false);
  });
});
