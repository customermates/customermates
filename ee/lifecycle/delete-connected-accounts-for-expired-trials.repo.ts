export abstract class DeleteConnectedAccountsForExpiredTrialsRepo {
  abstract findConnectedAccountIdsForExpiredTrialsUnscoped(): Promise<string[]>;
  abstract findConnectedAccountIdsForLapsedSubscriptionsUnscoped(): Promise<string[]>;
}
