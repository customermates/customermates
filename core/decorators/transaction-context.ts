import type { TransactionStore } from "./transaction-core";
import type { AppPrismaClient } from "@/prisma/db";

import { AsyncLocalStorage } from "node:async_hooks";

type WorkspaceTransactionStore = TransactionStore & {
  eventWakeups: Set<string>;
  reads?: Map<string, Promise<unknown>>;
};

export const transactionStorage = new AsyncLocalStorage<WorkspaceTransactionStore>();

export function getTransactionClient<T extends AppPrismaClient>(): T | undefined {
  return transactionStorage.getStore()?.client as T | undefined;
}
