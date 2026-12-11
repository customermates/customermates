import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { processIsRunning, processStartTime, tryAcquireLock } from "../lib/app-copy.mjs";

let root: string;
let lock: string;

function leaveLock(owner?: { pid: number; startTime: string | null }) {
  mkdirSync(lock);
  if (owner) writeFileSync(join(lock, "owner.json"), JSON.stringify(owner));
}

function ownerOf(path: string) {
  return JSON.parse(readFileSync(join(path, "owner.json"), "utf8")) as { pid: number; startTime: string | null };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "verify-copy-lock-"));
  lock = join(root, "self-hosted-digest.lock");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("verify copy lock", () => {
  it("takes a free lock and records its owner's process id and start time", () => {
    expect(tryAcquireLock(lock, { pid: 4242, startTime: "1234" })).toBe(true);
    expect(ownerOf(lock)).toEqual({ pid: 4242, startTime: "1234" });
  });

  it("takes over at once a lock whose owner process no longer exists", () => {
    leaveLock({ pid: 4242, startTime: "1234" });

    expect(tryAcquireLock(lock, { pid: 5151, startTime: "99", isRunning: () => false })).toBe(true);
    expect(ownerOf(lock)).toEqual({ pid: 5151, startTime: "99" });
  });

  it("waits for a lock whose owner still runs, however old it is", () => {
    leaveLock({ pid: 4242, startTime: "1234" });
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    utimesSync(lock, hourAgo, hourAgo);

    expect(tryAcquireLock(lock, { pid: 5151, startTime: "99", isRunning: () => true })).toBe(false);
    expect(ownerOf(lock)).toEqual({ pid: 4242, startTime: "1234" });
  });

  it("treats a lock without an owner record as stale only after 45 minutes", () => {
    leaveLock();

    expect(tryAcquireLock(lock, { pid: 5151, startTime: "99" })).toBe(false);
    expect(tryAcquireLock(lock, { pid: 5151, startTime: "99", now: Date.now() + 46 * 60 * 1000 })).toBe(true);
    expect(ownerOf(lock).pid).toBe(5151);
  });

  it("takes over the lock of a real process that has exited", () => {
    const { pid } = spawnSync(process.execPath, ["-e", ""]);
    leaveLock({ pid, startTime: null });

    expect(processIsRunning(pid, null)).toBe(false);
    expect(tryAcquireLock(lock, { pid: process.pid, startTime: processStartTime(process.pid) })).toBe(true);
  });

  it("recognises a running process and a reused process id by its start time", () => {
    const startTime = processStartTime(process.pid);

    expect(processIsRunning(process.pid, startTime)).toBe(true);
    if (startTime !== null) expect(processIsRunning(process.pid, `${startTime}0`)).toBe(false);
  });
});
