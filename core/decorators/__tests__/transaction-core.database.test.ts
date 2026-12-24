import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";

import { currentDatabase } from "../transaction-core";
import { runInTransaction } from "../transaction-runner";
import { Transaction } from "../transaction.decorator";
import { ValidateOutput } from "../validate-output.decorator";

import { createZodError } from "@/core/validation/validation.utils";
import { prisma } from "@/prisma/db";
import { describeDatabase } from "@/tests/helpers/database-test";

const LOCK = 20_261_224;

async function write(id: string): Promise<void> {
  await currentDatabase().$executeRaw`INSERT INTO transaction_core_test.entry (id) VALUES (${id})`;
}

async function isStored(id: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<unknown[]>`SELECT id FROM transaction_core_test.entry WHERE id = ${id}`;
  return rows.length > 0;
}

async function settings(): Promise<{ jit: string; lockTimeout: string }> {
  const [row] = await currentDatabase().$queryRaw<{ jit: string; lockTimeout: string }[]>`
    SELECT current_setting('jit') AS jit, current_setting('lock_timeout') AS "lockTimeout"`;
  return row;
}

class WriteWithWrongOutput {
  @Transaction
  @ValidateOutput(z.object({ id: z.uuid() }))
  async invoke(id: string) {
    await write(id);
    return { ok: true as const, data: { id } };
  }
}

describeDatabase("runInTransaction against PostgreSQL", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS transaction_core_test CASCADE`;
    await prisma.$executeRaw`CREATE SCHEMA transaction_core_test`;
    await prisma.$executeRaw`CREATE TABLE transaction_core_test.entry (id text PRIMARY KEY)`;
  });

  afterAll(async () => {
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS transaction_core_test CASCADE`;
    await prisma.$disconnect();
  });

  it("commits a successful result", async () => {
    const result = await runInTransaction(async () => {
      await write("commit");
      return { ok: true as const, data: "commit" };
    });

    expect(result).toEqual({ ok: true, data: "commit" });
    await expect(isStored("commit")).resolves.toBe(true);
  });

  it("rolls back when the result is a failure", async () => {
    const failure = { ok: false as const, error: createZodError("Expected business failure") };
    const result = await runInTransaction(async () => {
      await write("failure");
      return failure;
    });

    expect(result).toBe(failure);
    await expect(isStored("failure")).resolves.toBe(false);
  });

  it("rolls back the outer write when a transaction inside answers a failure", async () => {
    const failure = { ok: false as const, error: createZodError("Nested business failure") };
    const result = await runInTransaction(async () => {
      await write("nested");
      return runInTransaction(() => Promise.resolve(failure));
    });

    expect(result).toBe(failure);
    await expect(isStored("nested")).resolves.toBe(false);
  });

  it("rolls back a thrown error", async () => {
    const thrown = runInTransaction(async () => {
      await write("thrown");
      throw new Error("boom");
    });

    await expect(thrown).rejects.toThrow("boom");
    await expect(isStored("thrown")).resolves.toBe(false);
  });

  it("rolls back a write whose output is not what the interactor promises", async () => {
    await expect(new WriteWithWrongOutput().invoke("output")).rejects.toBeInstanceOf(z.ZodError);
    await expect(isStored("output")).resolves.toBe(false);
  });

  it("plans without just-in-time compilation, which costs more than short queries take", async () => {
    await expect(runInTransaction(settings)).resolves.toEqual({ jit: "off", lockTimeout: "5s" });
    await expect(runInTransaction(settings, { timeout: 20_000 })).resolves.toEqual({ jit: "off", lockTimeout: "20s" });
  });

  it("gives up a lock held elsewhere when the time of the transaction is over", async () => {
    const lock = () => currentDatabase().$executeRaw`SELECT pg_advisory_xact_lock(${LOCK}::bigint)`;
    const holder = new Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock($1::bigint)", [LOCK]);
      const startedAt = Date.now();
      await expect(runInTransaction(lock, { timeout: 2000 })).rejects.toThrow();
      expect(Date.now() - startedAt).toBeLessThan(10_000);
    } finally {
      await holder.query("ROLLBACK");
      await holder.end();
    }

    await expect(runInTransaction(lock, { timeout: 2000 })).resolves.toBeDefined();
  });

  it("returns clean connections after a transaction that ran out of time with queries under way", async () => {
    await expect(
      runInTransaction(() => Promise.all([1, 2, 3].map(() => currentDatabase().$queryRaw`SELECT pg_sleep(1.5)`)), {
        timeout: 2000,
      }),
    ).rejects.toThrow();

    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        runInTransaction(() => currentDatabase().$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`, { maxWait: 10_000 }),
      ),
    );
    expect(answers.flat()).toEqual(Array.from({ length: 12 }, () => ({ ok: 1 })));
  });
});
