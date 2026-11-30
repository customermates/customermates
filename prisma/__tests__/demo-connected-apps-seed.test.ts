import { describe, expect, it, vi } from "vitest";

import { DEMO_EXAMPLE_VISITOR } from "@/features/connected-apps/demo-connected-apps";

import type { SeedContext } from "../seeds/context";

import { DEMO_EXAMPLE_APPS, seedExampleConnectedApps } from "../seeds/connected-apps";
import { SEED_IDS } from "../seeds/context";

type Upsert = {
  where: { id?: string; clientId?: string };
  update: Record<string, unknown>;
  create: Record<string, unknown>;
};

function recordingContext() {
  const applications: Upsert[] = [];
  const tokens: Upsert[] = [];
  const prisma = {
    oauthApplication: { upsert: vi.fn((input: Upsert) => Promise.resolve(applications.push(input))) },
    oauthAccessToken: { upsert: vi.fn((input: Upsert) => Promise.resolve(tokens.push(input))) },
  };
  return { context: { prisma, ids: SEED_IDS } as unknown as SeedContext, applications, tokens };
}

const NOW = new Date("2026-11-30T12:00:00.000Z");

describe("seedExampleConnectedApps", () => {
  it("connects three example apps to Max that every demo visitor sees and the demo cleanup keeps", async () => {
    const { context, applications, tokens } = recordingContext();

    await seedExampleConnectedApps(context, NOW);

    expect(applications.map((entry) => entry.create.name)).toEqual(DEMO_EXAMPLE_APPS.map((app) => app.name));
    for (const entry of tokens) {
      expect(entry.create).toMatchObject({ userId: SEED_IDS.user, visitorSessionId: DEMO_EXAMPLE_VISITOR });
      expect((entry.create.refreshTokenExpiresAt as Date).getTime()).toBeGreaterThan(NOW.getTime());
      expect(typeof entry.create.accessToken).toBe("string");
      expect(entry.update).not.toHaveProperty("accessToken");
      expect(entry.update).not.toHaveProperty("refreshToken");
    }
    expect(new Set(tokens.map((entry) => entry.create.accessToken)).size).toBe(tokens.length);
  });
});
