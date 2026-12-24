#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, resolve } from "node:path";
import { parseArgs } from "node:util";

const LIST = "shared-files.json";

const USAGE = `${LIST} names the files that are kept equal in several repositories, each with the
fingerprint of the content they agreed on.

  record [PATH...]                            records changed files, adds the named ones, drops deleted ones
  status --other CLONE [--ref REF]            shows where the two repositories differ
  take --other CLONE [--ref REF] [PATH...]    copies what changed there and records it here

CLONE is a clone of the other repository, read through Git at REF (origin/main). Nothing is written there.
PATH is written as in the list: from the root of the repository. A file that goes on without the others
leaves the list when its line is deleted there.`;

const git = (root, ...args) =>
  execFileSync("git", ["-C", root, ...args], { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });

const fingerprint = (content) => createHash("sha256").update(content).digest("hex");

function contentOf(root, path) {
  if (isAbsolute(path) || normalize(path) !== path || path.startsWith("../"))
    throw new Error(`${path} is not written from the root of the repository`);
  const entry = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (!entry) return null;
  if (!entry.isFile()) throw new Error(`${path} is a folder or a link, only files are kept equal`);
  return readFileSync(join(root, path));
}

export function readList(root) {
  const content = contentOf(root, LIST);
  return content ? JSON.parse(content.toString("utf8")) : {};
}

function writeList(root, files) {
  const sorted = Object.fromEntries(Object.entries(files).sort(([left], [right]) => (left < right ? -1 : 1)));
  writeFileSync(join(root, LIST), `${JSON.stringify(sorted, null, 2)}\n`);
}

export function unrecordedChanges(root) {
  return Object.entries(readList(root))
    .filter(([path, recorded]) => {
      const content = contentOf(root, path);
      return !content || fingerprint(content) !== recorded;
    })
    .map(([path]) => path);
}

const stoodOnTheList = (root, ref, recorded) =>
  git(root, "log", "-1", "--format=%h", `-S${recorded}`, ref, "--", LIST).length > 0;

function stateOf(mine, theirs, here, there) {
  const theirsIsOld = Boolean(theirs) && stoodOnTheList(here.root, here.ref, theirs);
  const mineIsOld = Boolean(mine) && stoodOnTheList(there.root, there.ref, mine);
  if (!theirs) return mineIsOld ? "off the list there" : "new here";
  if (!mine) return theirsIsOld ? "off the list here" : "new there";
  if (theirsIsOld === mineIsOld) return "changed on both sides";
  return mineIsOld ? "changed there" : "changed here";
}

function differences(root, other) {
  const here = { root, ref: "HEAD", files: readList(root) };
  const there = { ...other, files: JSON.parse(git(other.root, "show", `${other.ref}:${LIST}`).toString("utf8")) };
  const paths = [...new Set([...Object.keys(here.files), ...Object.keys(there.files)])].sort();
  const rows = paths
    .filter((path) => here.files[path] !== there.files[path])
    .map((path) => ({ path, state: stateOf(here.files[path], there.files[path], here, there) }));
  return { rows, total: paths.length };
}

function status(root, other) {
  const { rows, total } = differences(root, other);
  const open = [...unrecordedChanges(root).map((path) => ({ path, state: "not recorded" })), ...rows];
  for (const { path, state } of open) console.log(`${state}\t${path}`);
  console.log(`${total} shared files, ${open.length} open`);
  return open.length ? 1 : 0;
}

const isCommitted = (root, path) =>
  git(root, "ls-files", "--", path).length > 0 && git(root, "status", "--porcelain", "--", path).length === 0;

const holdsWorkOfItsOwn = (root, path, content, recorded) =>
  recorded ? fingerprint(content) !== recorded : !isCommitted(root, path);

function take(root, other, named) {
  const { rows } = differences(root, other);
  const isNew = ({ state }) => state === "changed there" || state === "new there";
  const wanted = named.map((path) => rows.find((row) => row.path === path) ?? { path, state: "the same on both sides" });
  const refused = wanted.find((row) => !isNew(row));
  if (refused) throw new Error(`${refused.path} is ${refused.state}. Join different versions by hand, then record them`);

  const files = readList(root);
  for (const { path, state } of named.length ? wanted : rows.filter(isNew)) {
    const mine = contentOf(root, path);
    const theirs = git(other.root, "show", `${other.ref}:${path}`);
    const replaces = mine !== null && !mine.equals(theirs);
    if (replaces && state === "new there" && !named.length) {
      console.log(`left alone\t${path}\thas other content here, name it to take it`);
      continue;
    }
    if (replaces && holdsWorkOfItsOwn(root, path, mine, files[path]))
      throw new Error(`${path} holds changes that are not recorded or not committed`);
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), theirs);
    files[path] = fingerprint(theirs);
    writeList(root, files);
    console.log(`taken\t${path}`);
  }
  return 0;
}

function record(root, named) {
  const files = readList(root);
  const unknown = named.find((path) => !files[path] && !contentOf(root, path));
  if (unknown) throw new Error(`There is no ${unknown} in ${root}`);

  for (const path of [...named, ...unrecordedChanges(root)]) {
    const content = contentOf(root, path);
    if (content) files[path] = fingerprint(content);
    else delete files[path];
  }
  writeList(root, files);
  return 0;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { other: { type: "string" }, ref: { type: "string", default: "origin/main" } },
  });
  const [command, ...paths] = positionals;
  const root = git(process.cwd(), "rev-parse", "--show-toplevel").toString("utf8").trim();
  if (command === "record") return record(root, paths);
  if (!values.other || (command !== "status" && command !== "take")) throw new Error(USAGE);
  const other = { root: resolve(values.other), ref: values.ref };
  return command === "status" ? status(root, other) : take(root, other, paths);
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
