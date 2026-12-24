import { beforeEach, describe, expect, it, vi } from "vitest";

import { createZodError } from "@/core/validation/validation.utils";

const mocks = vi.hoisted(() => {
  const tx = { $executeRaw: vi.fn() };
  const prisma = {
    $transaction: vi.fn((fn: (client: typeof tx) => Promise<unknown>, _options?: unknown) => fn(tx)),
  };
  return { tx, prisma, captureException: vi.fn() };
});

vi.mock("@/prisma/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/core/observability/server", () => ({ captureException: mocks.captureException }));

const { afterCommit } = await import("../after-commit");
const { currentDatabase } = await import("../transaction-core");
const { runInTransaction } = await import("../transaction-runner");

const failure = { ok: false as const, error: createZodError("Expected business failure") };

describe("runInTransaction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("runs side effects once the result is committed", async () => {
    const sideEffect = vi.fn().mockResolvedValue(undefined);

    const result = await runInTransaction(async () => {
      await afterCommit(sideEffect);
      expect(sideEffect).not.toHaveBeenCalled();
      return { ok: true as const, data: "done" };
    });

    expect(result).toEqual({ ok: true, data: "done" });
    expect(sideEffect).toHaveBeenCalledOnce();
  });

  it("reports a side effect that fails and keeps the committed result", async () => {
    const error = new Error("The other service is down");
    const next = vi.fn().mockResolvedValue(undefined);

    const result = await runInTransaction(async () => {
      await afterCommit(() => Promise.reject(error));
      await afterCommit(next);
      return "done";
    });

    expect(result).toBe("done");
    expect(next).toHaveBeenCalledOnce();
    expect(mocks.captureException).toHaveBeenCalledExactlyOnceWith(error, { tags: { kind: "afterCommit-failure" } });
  });

  it("runs a side effect at once outside a transaction", async () => {
    const sideEffect = vi.fn().mockResolvedValue(undefined);
    await afterCommit(sideEffect);
    expect(sideEffect).toHaveBeenCalledOnce();
  });

  it("answers a returned failure after the rollback, without side effects", async () => {
    const sideEffect = vi.fn();
    let settled: unknown;
    mocks.prisma.$transaction.mockImplementationOnce((fn) =>
      fn(mocks.tx).catch((error: unknown) => {
        settled = error;
        throw error;
      }),
    );

    const result = await runInTransaction(async () => {
      await afterCommit(sideEffect);
      return failure;
    });

    expect(result).toBe(failure);
    expect(settled).toBeInstanceOf(Error);
    expect(sideEffect).not.toHaveBeenCalled();
  });

  it("joins an open transaction, which also rolls back for a failure returned inside", async () => {
    await expect(runInTransaction(() => runInTransaction(() => Promise.resolve(failure)))).resolves.toBe(failure);
    expect(mocks.prisma.$transaction).toHaveBeenCalledOnce();
  });

  it("rethrows an unexpected error unchanged", async () => {
    const error = new Error("database unavailable");
    await expect(runInTransaction(() => Promise.reject(error))).rejects.toBe(error);
  });

  it("does not mistake another envelope for a failure", async () => {
    const outcome = { ok: false as const, result: "Tool failure" };
    await expect(runInTransaction(() => Promise.resolve(outcome))).resolves.toBe(outcome);
  });

  it("waits for a lock as long as the transaction may take", async () => {
    await runInTransaction(() => Promise.resolve("done"));
    await runInTransaction(() => Promise.resolve("done"), { timeout: 2000, maxWait: 500 });

    const lockTimeouts = mocks.tx.$executeRaw.mock.calls
      .filter(([sql]) => (sql as string[])[0].includes("lock_timeout"))
      .map(([, value]) => value as string);
    expect(lockTimeouts).toEqual(["5000", "2000"]);
    expect(mocks.prisma.$transaction.mock.lastCall?.[1]).toMatchObject({ timeout: 2000, maxWait: 500 });
  });
});

describe("currentDatabase", () => {
  it("answers the client of the open transaction, outside one the shared client", async () => {
    expect(currentDatabase()).toBe(mocks.prisma);
    await expect(runInTransaction(() => Promise.resolve(currentDatabase()))).resolves.toBe(mocks.tx);
  });
});
