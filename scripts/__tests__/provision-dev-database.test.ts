import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEV_DATABASE } from "../lib/dev-database.config.mjs";
import { deriveWorktreeIdentity, LABELS } from "../lib/dev-database.mjs";

const { destroyDevDatabase, provideDevDatabase, spawnSync } = vi.hoisted(() => ({
  destroyDevDatabase: vi.fn(),
  provideDevDatabase: vi.fn(),
  spawnSync: vi.fn(),
}));

vi.mock("node:child_process", async (original) => ({ ...(await original<object>()), spawnSync }));
vi.mock("../lib/dev-database.mjs", async (original) => ({
  ...(await original<object>()),
  destroyDevDatabase,
  provideDevDatabase,
}));

const ROOT = "/work/customermates-example";
const URL = "postgresql://postgres:postgres@127.0.0.1:24321/customermates";
const { argv, exitCode } = process;

async function provision(...options: string[]) {
  process.argv = ["node", "provision-dev-database.mjs", ...options];
  await import("../provision-dev-database.mjs");
}

const printed = () => vi.mocked(console.log).mock.calls.flat().join("\n");

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  spawnSync.mockReturnValue({ status: 0, stdout: `${ROOT}\n` });
  provideDevDatabase.mockResolvedValue({ containerName: "example-db", major: 17, url: URL, volumeName: "example-pg" });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  process.argv = argv;
  process.exitCode = exitCode;
  vi.restoreAllMocks();
});

describe("development database provisioning", () => {
  it("keeps the names, labels and image under which local databases exist already", () => {
    const parent = mkdtempSync(join(tmpdir(), "customermates-db-provisioner-test-"));
    try {
      const folder = join(parent, "customermates-first");
      mkdirSync(folder);
      const { containerName, hash, volumeName } = deriveWorktreeIdentity(folder);
      expect(containerName).toBe(`customermates-first-${hash}-db`);
      expect(volumeName).toBe(`customermates-first-${hash}-postgres-17`);
    } finally {
      rmSync(parent, { force: true, recursive: true });
    }
    expect(LABELS).toEqual({
      owner: "com.customermates.dev-database",
      worktree: "com.customermates.worktree-id",
      major: "com.customermates.postgres-major",
      port: "com.customermates.host-port",
      schema: "com.customermates.provisioner-schema",
      invocation: "com.customermates.provisioner-invocation",
    });
    expect(DEV_DATABASE).toMatchObject({
      databaseName: "customermates",
      image: "pgvector/pgvector:0.8.1-pg17-bookworm",
    });
  });

  it("prints the exact address for both variables of .env", async () => {
    await provision();
    expect(provideDevDatabase).toHaveBeenCalledWith(ROOT, { recreate: false });
    expect(printed()).toContain(`\nDATABASE_URL="${URL}"\nDIRECT_URL="${URL}"`);
    expect(printed()).toContain("PostgreSQL 17 is ready for worktree customermates-example.");
    expect(printed()).not.toContain("removes");
  });

  it("removes the database only when asked to, and says so first", async () => {
    destroyDevDatabase.mockReturnValue(true);
    await provision("--destroy");
    expect(console.log).toHaveBeenNthCalledWith(
      1,
      "Destroying the explicitly selected local database for worktree customermates-example.",
    );
    expect(console.log).toHaveBeenCalledBefore(destroyDevDatabase);
    expect(destroyDevDatabase).toHaveBeenCalledWith(ROOT);
    expect(provideDevDatabase).not.toHaveBeenCalled();
  });

  it("makes the database anew only when asked to, and says so first", async () => {
    await provision("--recreate");
    expect(console.log).toHaveBeenNthCalledWith(
      1,
      "Recreating this database removes all local data; PostgreSQL major versions cannot share data directories.",
    );
    expect(console.log).toHaveBeenCalledBefore(provideDevDatabase);
    expect(provideDevDatabase).toHaveBeenCalledWith(ROOT, { recreate: true });
  });

  it("touches nothing for its help, outside a worktree and with an unknown option", async () => {
    await provision("--help");
    expect(printed()).toContain("Usage: yarn db:provision");

    vi.resetModules();
    await provision("--force");
    expect(console.error).toHaveBeenLastCalledWith("Database provisioning failed: Unknown option: --force");

    vi.resetModules();
    spawnSync.mockReturnValue({ status: 128, stdout: "" });
    await provision();
    expect(console.error).toHaveBeenLastCalledWith(
      "Database provisioning failed: Run this command from a Git worktree.",
    );
    expect(process.exitCode).toBe(1);
    expect(provideDevDatabase).not.toHaveBeenCalled();
    expect(destroyDevDatabase).not.toHaveBeenCalled();
  });
});
