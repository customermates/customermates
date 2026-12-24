import * as ErrorReporter from "@/core/observability/server";

import { getTransactionClient, transactionStorage } from "./transaction-context";

import { prisma, type AppPrismaClient } from "@/prisma/db";
import { isInteractorFailure, type InteractorOutcome } from "@/core/validation/validation.utils";

export const DEFAULT_TRANSACTION_TIMEOUT_MS = 5000;

export type TransactionStore = {
  client: AppPrismaClient;
  afterCommit: (() => Promise<void>)[];
};

type OpenStore = NonNullable<ReturnType<typeof transactionStorage.getStore>>;

type ClientTransactionOptions = {
  timeout?: number;
  maxWait?: number;
  lockTimeout?: number;
  isolationLevel?: "RepeatableRead";
};

class InteractorFailureRollback extends Error {
  constructor(public readonly failure: Extract<InteractorOutcome<never>, { ok: false }>) {
    super("Rolling back an expected interactor failure.");
  }
}

export function currentDatabase(): AppPrismaClient {
  return getTransactionClient<AppPrismaClient>() ?? prisma;
}

export async function runClientTransaction<T>(
  options: ClientTransactionOptions,
  prepare: (client: AppPrismaClient) => OpenStore | Promise<OpenStore>,
  fn: () => Promise<T>,
): Promise<T> {
  const client = currentDatabase();
  if (!client.$transaction) return await fn();

  const { lockTimeout, ...clientOptions } = options;
  const lockTimeoutMs = String(lockTimeout ?? options.timeout ?? DEFAULT_TRANSACTION_TIMEOUT_MS);
  let afterCommit: TransactionStore["afterCommit"] = [];
  let result: T;
  try {
    result = await client.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT set_config('lock_timeout', ${lockTimeoutMs}, true), set_config('jit', 'off', true)`;

      const store = await prepare(tx);
      const outcome = await transactionStorage.run(store, fn);
      if (isInteractorFailure(outcome)) throw new InteractorFailureRollback(outcome);

      afterCommit = store.afterCommit;
      return outcome;
    }, clientOptions);
  } catch (error) {
    if (error instanceof InteractorFailureRollback) return error.failure as T;
    throw error;
  }

  await flushAfterCommit(afterCommit);
  return result;
}

async function flushAfterCommit(afterCommit: TransactionStore["afterCommit"]): Promise<void> {
  await Promise.all(
    afterCommit.map((commitFn) =>
      commitFn().catch((err: unknown) => {
        ErrorReporter.captureException(err, { tags: { kind: "afterCommit-failure" } });
      }),
    ),
  );
}
