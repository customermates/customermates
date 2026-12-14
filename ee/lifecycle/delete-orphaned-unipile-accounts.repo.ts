export abstract class DeleteOrphanedUnipileAccountsRepo {
  abstract findActiveUnipileAccountIdsUnscoped(): Promise<string[]>;
}
