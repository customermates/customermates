import { DAY_MS } from "@/core/utils/date";

export const DEMO_EXAMPLE_VISITOR = "demo-example";

export const DEMO_GRANT_TTL_MS = DAY_MS;

export function demoGrantVisitors(sessionId: string): string[] {
  return [sessionId, DEMO_EXAMPLE_VISITOR];
}

export function demoGrantCutoff(now: Date): Date {
  return new Date(now.getTime() - DEMO_GRANT_TTL_MS);
}

export function demoGrantPruneWhere(now: Date) {
  return {
    createdAt: { lt: demoGrantCutoff(now) },
    OR: [{ visitorSessionId: null }, { visitorSessionId: { not: DEMO_EXAMPLE_VISITOR } }],
  };
}
