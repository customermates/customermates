export abstract class DeleteConnectedAccountsForInactiveOwnersRepo {
  abstract findConnectedAccountIdsForInactiveOwnersUnscoped(): Promise<string[]>;
}
