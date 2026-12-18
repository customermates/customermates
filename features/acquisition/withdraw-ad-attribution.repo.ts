export abstract class WithdrawAdAttributionRepo {
  abstract clearAdAttributionForUser(args: { userId: string }): Promise<boolean>;
}
