import { DAY_MS } from "@/core/utils/date";

export const TRASH_RETENTION_DAYS = 30;

export function trashDaysLeft(expiresAt: Date, now = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAt.getTime() - now) / DAY_MS));
}
