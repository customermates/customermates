import { hashPassword } from "better-auth/crypto";

import { SYNTHETIC_COMPANY_USERS } from "@/core/config/synthetic-seed-user";

import type { SeedContext } from "./context";

import { SYNTHETIC_AVATAR_URLS } from "./avatars";
import { SEED_IDS } from "./context";
import { seedCompanyMembers } from "./members";
import { reconcileAuthUserId } from "./helpers";
import { TEAM_SOLUTION_WORKSPACE } from "./solutions/solution-workspaces";
import { TEAM_WORKSPACE_NAME } from "./solutions/team-workspace";
import { seedRoles } from "./roles";
import { SYNTHETIC_SEED_TIMELINE } from "./timeline";

const SYNTHETIC_COMPANY = {
  ...SYNTHETIC_SEED_TIMELINE.company,
  createdByAuthUserId: SEED_IDS.user,
  name: TEAM_WORKSPACE_NAME,
} as const;

export const SYNTHETIC_SUBSCRIPTION = {
  agentCreditAnchorAt: SYNTHETIC_SEED_TIMELINE.company.createdAt,
  plan: "pro",
  quantity: null,
  status: "active",
} as const;

type SyntheticAuthIdentityDefinition = Readonly<{
  avatarPath: string;
  credentialAccountId: string;
  email: string;
  name: string;
  userId: string;
}>;

export const SYNTHETIC_AUTH_IDENTITY_DEFINITIONS = [
  {
    avatarPath: SYNTHETIC_AVATAR_URLS.maxBergmann,
    credentialAccountId: SEED_IDS.maxBergmannCredentialAccount,
    email: SYNTHETIC_COMPANY_USERS.maxBergmann.email,
    name: SYNTHETIC_COMPANY_USERS.maxBergmann.name,
    userId: SEED_IDS.user,
  },
  {
    avatarPath: SYNTHETIC_AVATAR_URLS.sofiaRossi,
    credentialAccountId: SEED_IDS.sofiaRossiCredentialAccount,
    email: SYNTHETIC_COMPANY_USERS.sofiaRossi.email,
    name: SYNTHETIC_COMPANY_USERS.sofiaRossi.name,
    userId: SEED_IDS.sofiaRossiUser,
  },
  {
    avatarPath: SYNTHETIC_AVATAR_URLS.elenaHoffmann,
    credentialAccountId: SEED_IDS.elenaHoffmannCredentialAccount,
    email: SYNTHETIC_COMPANY_USERS.elenaHoffmann.email,
    name: SYNTHETIC_COMPANY_USERS.elenaHoffmann.name,
    userId: SEED_IDS.elenaHoffmannUser,
  },
] satisfies readonly SyntheticAuthIdentityDefinition[];

export async function seedIdentity(context: SeedContext): Promise<void> {
  const { prisma, ids, sharedUserPassword } = context;

  const password = await hashPassword(sharedUserPassword);

  await prisma.company.upsert({
    where: { id: ids.company },
    update: SYNTHETIC_COMPANY,
    create: { id: ids.company, slug: TEAM_SOLUTION_WORKSPACE.slug, ...SYNTHETIC_COMPANY },
  });

  await seedRoles(context);

  for (const identity of SYNTHETIC_AUTH_IDENTITY_DEFINITIONS) {
    const authUser = {
      companyId: ids.company,
      email: identity.email,
      emailVerified: true,
      image: identity.avatarPath,
      isPlatformOperator: false,
      name: identity.name,
    };

    await reconcileAuthUserId(context, identity.userId, identity.email);
    await prisma.authUser.upsert({
      where: { id: identity.userId },
      update: authUser,
      create: { id: identity.userId, ...authUser },
    });
  }

  await seedCompanyMembers(context);

  for (const identity of SYNTHETIC_AUTH_IDENTITY_DEFINITIONS) {
    await prisma.authAccount.deleteMany({
      where: {
        id: { not: identity.credentialAccountId },
        providerId: "credential",
        userId: identity.userId,
      },
    });
    const credentialAccount = {
      accountId: identity.userId,
      password,
      providerId: "credential",
      userId: identity.userId,
    };

    await prisma.authAccount.upsert({
      where: { id: identity.credentialAccountId },
      update: credentialAccount,
      create: { id: identity.credentialAccountId, ...credentialAccount },
    });
  }

  await prisma.subscription.upsert({
    where: { companyId: ids.company },
    select: { id: true },
    update: SYNTHETIC_SUBSCRIPTION,
    create: {
      id: ids.subscription,
      companyId: ids.company,
      ...SYNTHETIC_SUBSCRIPTION,
    },
  });
}
