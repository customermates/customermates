import type { AppPrismaClient } from "@/prisma/db";

export async function withConfirmedLogin<T extends { email: string }>(
  prisma: AppPrismaClient,
  users: T[],
): Promise<T[]> {
  if (users.length === 0) return [];

  const logins = await prisma.authUser.findMany({
    where: { email: { in: users.map((user) => user.email), mode: "insensitive" }, emailVerified: true },
    select: { email: true },
  });
  const confirmed = new Set(logins.map((login) => login.email.toLowerCase()));

  return users.filter((user) => confirmed.has(user.email.toLowerCase()));
}
