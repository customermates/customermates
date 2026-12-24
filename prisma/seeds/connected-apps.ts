import { randomBytes } from "node:crypto";

import { DEMO_EXAMPLE_VISITOR } from "@/features/connected-apps/demo-connected-apps";
import { DAY_MS } from "@/core/utils/date";

import type { SeedContext } from "./context";

import { storyMoment } from "./timeline";

type ExampleApp = { key: string; name: string; device: string; connectedDaysAgo: number; activeDaysAgo: number };

/**
 * Three AI apps Max connected, so the Connected apps page of the demo is never empty. They belong to every visitor's
 * view (DEMO_EXAMPLE_VISITOR) and are the only grants the nightly reseed and the 24-hour demo cleanup keep.
 */
export const DEMO_EXAMPLE_APPS: readonly ExampleApp[] = [
  { key: "claude", name: "Claude", device: "MacBook Pro", connectedDaysAgo: 21, activeDaysAgo: 0 },
  { key: "chatgpt", name: "ChatGPT", device: "iPhone", connectedDaysAgo: 9, activeDaysAgo: 1 },
  { key: "cursor", name: "Cursor", device: "Windows laptop", connectedDaysAgo: 4, activeDaysAgo: 2 },
];

const REFRESHABLE_DAYS = 30;

function secret(): string {
  return randomBytes(32).toString("base64url");
}

export async function seedExampleConnectedApps(context: SeedContext, now = new Date()): Promise<void> {
  const { prisma, ids } = context;

  for (const app of DEMO_EXAMPLE_APPS) {
    const clientId = `demo-example-${app.key}`;
    const application = {
      name: app.name,
      metadata: JSON.stringify({ device: app.device }),
      redirectUrls: "https://example.invalid/callback",
      type: "public",
      disabled: false,
    };
    await prisma.oauthApplication.upsert({
      where: { clientId },
      update: application,
      create: { id: clientId, clientId, ...application },
    });

    const connectedAt = storyMoment(app.connectedDaysAgo, 0);
    const lastActiveAt = new Date(now.getTime() - app.activeDaysAgo * DAY_MS);
    const token = {
      clientId,
      userId: ids.user,
      scopes: "openid profile email offline_access",
      companyId: null,
      accountWide: true,
      visitorSessionId: DEMO_EXAMPLE_VISITOR,
      accessTokenExpiresAt: new Date(now.getTime() + DAY_MS),
      refreshTokenExpiresAt: new Date(now.getTime() + REFRESHABLE_DAYS * DAY_MS),
      createdAt: connectedAt,
      updatedAt: lastActiveAt,
    };
    await prisma.oauthAccessToken.upsert({
      where: { id: clientId },
      update: token,
      create: { id: clientId, accessToken: secret(), refreshToken: secret(), ...token },
    });
  }
}
