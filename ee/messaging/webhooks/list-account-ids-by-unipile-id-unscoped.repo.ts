export abstract class ListAccountIdsByUnipileIdUnscopedRepo {
  abstract listAccountIdsByUnipileIdUnscoped(unipileAccountId: string): Promise<string[]>;
}
