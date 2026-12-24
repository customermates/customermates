import { transactionStorage } from "./transaction-context";
import { DEFAULT_TRANSACTION_TIMEOUT_MS, runClientTransaction } from "./transaction-core";
import { tenantStorage } from "./tenant-context";

import { Prisma } from "@/generated/prisma";

export const INTERACTIVE_COMPANY_LOCK_WAIT_MS = 5000;

type TransactionOptions = {
  companyId?: string;
  timeout?: number;
  maxWait?: number;
  readOnly?: boolean;
  companyLockWait?: number;
  lockCompany?: false;
};

function companyToLock({ companyId, readOnly, lockCompany }: TransactionOptions): string | undefined {
  if (readOnly || lockCompany === false) return undefined;
  if (companyId) return companyId;

  const tenant = tenantStorage.getStore();
  return tenant?.bypass ? undefined : tenant?.user?.companyId;
}

export async function runInTransaction<T>(fn: () => Promise<T>, options: TransactionOptions = {}): Promise<T> {
  const { timeout, maxWait, readOnly } = options;
  const lockedCompanyId = companyToLock(options);
  const lockTimeout = timeout ?? DEFAULT_TRANSACTION_TIMEOUT_MS;
  const companyLockWait = Math.min(lockTimeout, options.companyLockWait ?? INTERACTIVE_COMPANY_LOCK_WAIT_MS);

  return await runClientTransaction(
    {
      timeout,
      maxWait,
      lockTimeout: lockedCompanyId ? companyLockWait : lockTimeout,
      isolationLevel: readOnly ? "RepeatableRead" : undefined,
    },
    async (client) => {
      if (readOnly) await client.$executeRaw`SET TRANSACTION READ ONLY`;
      if (lockedCompanyId) {
        await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockedCompanyId}, 0))`;
        if (companyLockWait !== lockTimeout)
          await client.$executeRaw`SELECT set_config('lock_timeout', ${String(lockTimeout)}, true)`;
      }

      return { client, afterCommit: [], eventWakeups: new Set(), reads: readOnly ? new Map() : undefined };
    },
    fn,
  );
}

let savepointSequence = 0;

export async function runInSavepoint<T>(
  fn: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  const store = transactionStorage.getStore();
  if (!store) throw new Error("runInSavepoint needs an open transaction");
  const name = Prisma.raw(`savepoint_${++savepointSequence}`);
  const afterCommit = store.afterCommit.length;
  const eventWakeups = new Set(store.eventWakeups);
  await store.client.$executeRaw`SAVEPOINT ${name}`;
  try {
    const value = await fn();
    await store.client.$executeRaw`RELEASE SAVEPOINT ${name}`;
    return { ok: true, value };
  } catch (error) {
    await store.client.$executeRaw`ROLLBACK TO SAVEPOINT ${name}`;
    store.afterCommit.length = afterCommit;
    store.eventWakeups.clear();
    for (const wakeup of eventWakeups) store.eventWakeups.add(wakeup);
    return { ok: false, error };
  }
}
