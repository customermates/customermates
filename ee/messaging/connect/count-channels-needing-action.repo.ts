export abstract class CountChannelsNeedingActionRepo {
  abstract countAccountsNeedingAction(): Promise<number>;
}
