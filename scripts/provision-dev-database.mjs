#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { basename } from "node:path";

import { destroyDevDatabase, parseArguments, provideDevDatabase } from "./lib/dev-database.mjs";

const USAGE = `Usage: yarn db:provision [--recreate | --destroy]

Creates or starts this worktree's PostgreSQL container and prints its local connection URL.

  --recreate  Explicitly remove the owned container and volume before provisioning
  --destroy   Explicitly remove the owned container and volume, then exit
  --help      Show this help`;

function worktreeRoot() {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (result.error || result.status !== 0) throw new Error("Run this command from a Git worktree.");
  return result.stdout.trim();
}

async function main() {
  const { destroy, help, recreate } = parseArguments(process.argv.slice(2));
  if (help) return USAGE;

  const root = worktreeRoot();
  const worktree = `worktree ${basename(root)}`;
  if (destroy) {
    console.log(`Destroying the explicitly selected local database for ${worktree}.`);
    return destroyDevDatabase(root)
      ? `The container and volume of ${worktree} are removed.`
      : `No owned database resources exist for ${worktree}.`;
  }

  if (recreate)
    console.log(
      "Recreating this database removes all local data; PostgreSQL major versions cannot share data directories.",
    );
  const { containerName, major, url, volumeName } = await provideDevDatabase(root, { recreate });
  return [
    `PostgreSQL ${major} is ready for ${worktree}.`,
    `Container: ${containerName}`,
    `Volume: ${volumeName}`,
    "",
    `DATABASE_URL="${url}"`,
    `DIRECT_URL="${url}"`,
  ].join("\n");
}

try {
  console.log(await main());
} catch (error) {
  console.error(`Database provisioning failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
