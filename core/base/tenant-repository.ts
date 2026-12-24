import { afterCommit } from "../decorators/after-commit";
import { currentDatabase } from "../decorators/transaction-core";
import { runInTransaction } from "../decorators/transaction-runner";

import { UserAccessor } from "./user-accessor";

export abstract class TenantRepository extends UserAccessor {
  public get prisma() {
    return currentDatabase();
  }

  protected runAfterCommit(fn: () => Promise<void>): Promise<void> {
    return afterCommit(fn);
  }

  protected withCompanyTransaction<T>(companyId: string, fn: () => Promise<T>): Promise<T> {
    return runInTransaction(fn, { companyId });
  }
}
