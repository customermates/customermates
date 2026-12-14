export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export function assertValidDate(value: Date, description: string): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new Error(`${description} is invalid.`);
}
