import type { TenantUser } from "@/core/types/tenant-user";

import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
  };
  const transaction = vi.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
  return { tx, transaction };
});

vi.mock("@/prisma/db", () => ({ prisma: { $transaction: db.transaction } }));

const { runWithTenant, runWithoutTenant } = await import("../tenant-context");
const { runInTransaction } = await import("../transaction-runner");
const { readOnceInTransaction } = await import("../read-once-in-transaction");

describe("runInTransaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.transaction.mockImplementation((fn) => fn(db.tx));
  });

  describe("company lock", () => {
    const user = { id: "user-1", companyId: "company-of-the-user" } as TenantUser;
    const lockedCompanies = () =>
      db.tx.$executeRaw.mock.calls
        .filter(([sql]) => String((sql as string[]).join("?")).includes("pg_advisory_xact_lock"))
        .map(([, companyId]) => companyId as string);
    const run = (options?: Parameters<typeof runInTransaction>[1]) =>
      runInTransaction(() => Promise.resolve("done"), options);

    it("locks the named company or that of the user", async () => {
      await run({ companyId: "named-company" });
      await runWithTenant(user, () => run());
      await runWithTenant(user, () => run({ companyId: "named-company" }));

      expect(lockedCompanies()).toEqual(["named-company", "company-of-the-user", "named-company"]);
    });

    it("locks nothing without a company, for a reader and when the caller opts out", async () => {
      await run();
      await runWithoutTenant(() => run());
      await runWithTenant(user, () => run({ readOnly: true }));
      await run({ companyId: "named-company", lockCompany: false });

      expect(lockedCompanies()).toEqual([]);
    });

    it("sets the wait for a lock back once it holds the company", async () => {
      const lockTimeouts = () =>
        db.tx.$executeRaw.mock.calls
          .filter(([sql]) => (sql as string[])[0].includes("lock_timeout"))
          .map(([, value]) => value as string);

      await run({ companyId: "named-company", timeout: 20_000, companyLockWait: 1000 });
      expect(lockTimeouts()).toEqual(["1000", "20000"]);

      db.tx.$executeRaw.mockClear();
      await run({ companyId: "named-company" });
      expect(lockTimeouts()).toEqual(["5000"]);
    });
  });

  it("shares concurrent reads, including nested readers, only within one read-only transaction", async () => {
    const load = vi.fn(() => Promise.resolve({ revision: 1 }));
    const read = () => readOnceInTransaction("model:workspace-a", load);
    const values = await runInTransaction(() => Promise.all([read(), runInTransaction(read)]), { readOnly: true });
    expect(values[0]).toBe(values[1]);
    expect(load).toHaveBeenCalledOnce();
    await runInTransaction(read, { readOnly: true });
    await read();
    await read();
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("keeps workspace and actor reads separate, including simultaneous transactions", async () => {
    const load = vi.fn(() => Promise.resolve({}));
    const read = (key: string) => readOnceInTransaction(key, load);
    const scopes = await Promise.all(
      [1, 2].map(() =>
        runInTransaction(() => Promise.all([read("policy:a:alice"), read("policy:a:bob"), read("policy:b:alice")]), {
          readOnly: true,
        }),
      ),
    );
    expect(load).toHaveBeenCalledTimes(6);
    expect(new Set(scopes.flat()).size).toBe(6);
  });

  it("keeps reads fresh during writes, even when a nested reader requests read-only mode", async () => {
    let revision = 1;
    const read = () => readOnceInTransaction("model:a", () => Promise.resolve(revision));
    await runInTransaction(async () => {
      expect(await read()).toBe(1);
      revision = 2;
      expect(await runInTransaction(read, { readOnly: true })).toBe(2);
    });
  });

  it("evicts failed reads and discards all shared reads after rollback", async () => {
    const error = new Error("read failed");
    const load = vi.fn().mockRejectedValueOnce(error).mockResolvedValue({ revision: 2 });
    const read = () => readOnceInTransaction("model:a", load);
    await expect(
      runInTransaction(
        async () => {
          await expect(Promise.all([read(), read()])).rejects.toBe(error);
          expect(load).toHaveBeenCalledOnce();
          await read();
          expect(load).toHaveBeenCalledTimes(2);
          throw error;
        },
        { readOnly: true },
      ),
    ).rejects.toBe(error);
    await runInTransaction(read, { readOnly: true });
    expect(load).toHaveBeenCalledTimes(3);
  });
});
