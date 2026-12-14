export abstract class ExpireAdAttributionRepo {
  abstract expireAdAttributionUnscoped(now: Date): Promise<number>;
}
