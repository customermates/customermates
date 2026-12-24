import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, expect, it, vi } from "vitest";
import { z } from "zod";

import { prismaClientError } from "@/core/errors/prisma-client-error";
import { prisma } from "@/prisma/db";
import { describeDatabase } from "@/tests/helpers/database-test";

import { runWithoutTenant } from "../tenant-context";
import { currentDatabase } from "../transaction-core";
import { runInTransaction } from "../transaction-runner";
import { Write } from "../write.decorator";

vi.mock("@/core/validation/zod-error-map-server", () => ({
  getZodParseContext: () => Promise.resolve({}),
}));

const fixtureIds: string[] = [];

class OutputValidatedWriteFixture {
  @Write({
    input: z.object({ companyId: z.uuid() }),
    output: z.object({ id: z.uuid() }),
  })
  async invoke(data: { companyId: string }): Promise<{ ok: true; data: { id: string } }> {
    await currentDatabase().company.create({ data: { id: data.companyId } });
    return { ok: true, data: { id: "invalid-output-id" } };
  }
}

async function withLockedCompany(companyId: string, run: () => Promise<void>): Promise<void> {
  const holder = new Client({ connectionString: process.env.DATABASE_URL });
  await holder.connect();
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [companyId]);
    await run();
  } finally {
    await holder.query("ROLLBACK");
    await holder.end();
  }
}

function setting(name: string, options: Parameters<typeof runInTransaction>[1]): Promise<string> {
  return runWithoutTenant(() =>
    runInTransaction(async () => {
      const [row] = await currentDatabase().$queryRaw<{ value: string }[]>`SELECT current_setting(${name}) AS value`;
      return row.value;
    }, options),
  );
}

describeDatabase("workspace transactions against PostgreSQL", { timeout: 120_000 }, () => {
  afterAll(async () => {
    await runWithoutTenant(() => prisma.company.deleteMany({ where: { id: { in: fixtureIds } } }));
    await prisma.$disconnect();
  });

  it("ends a wait on a busy company within the transaction timeout", async () => {
    const companyId = randomUUID();
    await withLockedCompany(companyId, async () => {
      const startedAt = Date.now();
      await expect(
        runWithoutTenant(() => runInTransaction(() => Promise.resolve("blocked"), { companyId, timeout: 2000 })),
      ).rejects.toThrow();
      expect(Date.now() - startedAt).toBeLessThan(10_000);
    });
    await expect(
      runWithoutTenant(() => runInTransaction(() => Promise.resolve("free"), { companyId, timeout: 2000 })),
    ).resolves.toBe("free");
  });

  it("bounds the wait for a busy company lock separately and reports it as a busy service", async () => {
    const companyId = randomUUID();
    const options = { companyId, timeout: 20_000, companyLockWait: 1000 };
    await withLockedCompany(companyId, async () => {
      const startedAt = Date.now();
      const error = await runWithoutTenant(() => runInTransaction(() => Promise.resolve("blocked"), options)).catch(
        (caught: unknown) => caught,
      );
      expect(Date.now() - startedAt).toBeLessThan(8000);
      expect(prismaClientError(error)).toMatchObject({ status: 429, kind: "rate_limit" });
    });
    await expect(setting("lock_timeout", options)).resolves.toBe("20s");
  });

  it("reads from one snapshot and refuses writes in a read-only transaction", async () => {
    const readOnly = { companyId: randomUUID(), readOnly: true };
    await expect(setting("transaction_read_only", readOnly)).resolves.toBe("on");
    await expect(setting("transaction_isolation", readOnly)).resolves.toBe("repeatable read");
    await expect(setting("jit", readOnly)).resolves.toBe("off");
    await expect(setting("transaction_read_only", {})).resolves.toBe("off");
  });

  it("rolls back a write when output validation rejects", async () => {
    const companyId = randomUUID();
    fixtureIds.push(companyId);

    await expect(
      runWithoutTenant(() => new OutputValidatedWriteFixture().invoke({ companyId })),
    ).rejects.toBeInstanceOf(z.ZodError);
    await expect(runWithoutTenant(() => prisma.company.findUnique({ where: { id: companyId } }))).resolves.toBeNull();
  });
});
