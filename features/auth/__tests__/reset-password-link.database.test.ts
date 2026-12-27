import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { describeDatabase } from "@/tests/helpers/database-test";

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: "localhost:4000", origin: "http://localhost:4000" })),
  cookies: () => Promise.resolve({ get: () => undefined, set: () => undefined, delete: () => undefined }),
}));
vi.mock("@/core/di", async () => {
  const { AuthService } = await import("../auth.service");
  const service = new AuthService({} as never);
  return { getAuthService: () => service };
});
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

const LINK_INVALID = { redirect: "/auth/forgot-password?info=RESET_LINK_INVALID" };
const NEW_PASSWORD = "ReplacementHorse123!";

async function db() {
  const { prisma } = await import("@/prisma/db");
  return prisma;
}

async function resetPassword(token: string) {
  const { ResetPasswordInteractor } = await import("../reset-password.interactor");
  const { AuthService } = await import("../auth.service");
  const interactor = new ResetPasswordInteractor(new AuthService({} as never), {
    resolve: vi.fn().mockResolvedValue({ status: "absent" }),
  } as never);
  return interactor.invoke({ password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD, token });
}

describeDatabase("reset link of the password reset", () => {
  let userId: string;

  async function seedLink(expiresAt: Date): Promise<string> {
    const token = randomUUID();
    const now = new Date();
    await (
      await db()
    ).authVerification.create({
      data: {
        id: randomUUID(),
        identifier: `reset-password:${token}`,
        value: userId,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      },
    });
    return token;
  }

  beforeEach(async () => {
    userId = randomUUID();
    const now = new Date();
    await (
      await db()
    ).authUser.create({
      data: {
        id: userId,
        email: `reset-${userId}@example.test`,
        name: "Reset",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const prisma = await db();
    await prisma.authVerification.deleteMany({ where: { value: userId } });
    await prisma.authUser.deleteMany({ where: { id: userId } });
  });

  it("calls an unknown, an expired and a used link invalid", async () => {
    await expect(resetPassword("no-such-link")).resolves.toEqual(LINK_INVALID);
    await expect(resetPassword(await seedLink(new Date(Date.now() - 1000)))).resolves.toEqual(LINK_INVALID);

    const link = await seedLink(new Date(Date.now() + 60_000));
    await expect(resetPassword(link)).resolves.toEqual({ redirect: "/auth/signin" });
    await expect(resetPassword(link)).resolves.toEqual(LINK_INVALID);
  });

  it("does not call a valid link invalid when the new password cannot be saved", async () => {
    const { auth } = await import("@/features/auth/better-auth");
    const { internalAdapter } = await auth.$context;
    vi.spyOn(internalAdapter, "createAccount").mockRejectedValue(new Error("connection lost"));

    await expect(resetPassword(await seedLink(new Date(Date.now() + 60_000)))).rejects.toThrow("connection lost");
  });
});
