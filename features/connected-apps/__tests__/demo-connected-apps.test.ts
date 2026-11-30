import { describe, expect, it } from "vitest";

import {
  DEMO_EXAMPLE_VISITOR,
  DEMO_GRANT_TTL_MS,
  demoGrantCutoff,
  demoGrantPruneWhere,
  demoGrantVisitors,
} from "../demo-connected-apps";

const NOW = new Date("2026-11-30T12:00:00.000Z");

describe("demo connected apps", () => {
  it("lets a visitor see the grants of their own browser session and the seeded examples", () => {
    expect(demoGrantVisitors("session-1")).toEqual(["session-1", DEMO_EXAMPLE_VISITOR]);
  });

  it("removes visitor grants older than a day and keeps the examples", () => {
    expect(DEMO_GRANT_TTL_MS).toBe(86_400_000);
    expect(demoGrantCutoff(NOW)).toEqual(new Date("2026-11-29T12:00:00.000Z"));
    expect(demoGrantPruneWhere(NOW)).toEqual({
      createdAt: { lt: new Date("2026-11-29T12:00:00.000Z") },
      OR: [{ visitorSessionId: null }, { visitorSessionId: { not: DEMO_EXAMPLE_VISITOR } }],
    });
  });
});
