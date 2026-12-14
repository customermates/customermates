import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => {
    const translate = (key: string) => key;
    return Promise.resolve(Object.assign(translate, { raw: translate }));
  },
}));

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;
const IDENTIFIER = "mcp-directory-confirmation-used";
const usedIds: string[] = [];

async function service() {
  const { AuthService } = await import("../auth.service");
  return new AuthService({} as never);
}

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

function tokenId() {
  const id = randomUUID();
  usedIds.push(`${IDENTIFIER}:${id}`);
  return id;
}

afterEach(async () => {
  if (!databaseUrl || usedIds.length === 0) return;
  await (await db()).authVerification.deleteMany({ where: { id: { in: usedIds.splice(0) } } });
});

describeDatabase("MCP directory confirmation tokens", () => {
  it("accepts a token once and refuses every later use", async () => {
    const auth = await service();
    const id = tokenId();
    const expiresAt = new Date(Date.now() + 15 * 60_000);

    expect(await auth.consumeMcpConfirmationToken(id, expiresAt)).toBe(true);
    expect(await auth.consumeMcpConfirmationToken(id, expiresAt)).toBe(false);
  });

  it("lets only one of two simultaneous uses through", async () => {
    const auth = await service();
    const id = tokenId();
    const expiresAt = new Date(Date.now() + 15 * 60_000);

    const results = await Promise.all([
      auth.consumeMcpConfirmationToken(id, expiresAt),
      auth.consumeMcpConfirmationToken(id, expiresAt),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("removes used tokens once they have expired", async () => {
    const auth = await service();
    const stale = tokenId();
    const now = new Date();
    await auth.consumeMcpConfirmationToken(stale, new Date(now.getTime() - 1_000), new Date(now.getTime() - 60_000));

    await auth.consumeMcpConfirmationToken(tokenId(), new Date(now.getTime() + 60_000), now);

    expect(await (await db()).authVerification.findUnique({ where: { id: `${IDENTIFIER}:${stale}` } })).toBeNull();
  });
});
