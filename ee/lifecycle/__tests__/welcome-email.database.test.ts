import { randomUUID } from "node:crypto";

import { render } from "@react-email/render";
import { createTranslator } from "next-intl";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type * as NextServer from "next/server";
import type { OutgoingMail } from "@/features/email/mail-transport";
import type { TenantUser } from "@/features/user/user.schema";
import type { Status, SubscriptionStatus } from "@/generated/prisma";

import { PermissionService } from "@/core/base/permission.service";
import { PrismaBillingUsageRepo } from "@/features/billing-usage/prisma-billing-usage.repository";
import messages from "@/i18n/locales/en.json";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";

const afterResponseTasks = vi.hoisted(() => [] as (() => Promise<unknown>)[]);

vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: (namespace?: string) =>
    Promise.resolve(createTranslator({ locale: "en", messages, namespace: namespace as never })),
}));
vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    DATABASE_URL: process.env.DATABASE_URL,
    BASE_URL: "http://localhost:4000",
    NODE_ENV: "test",
  },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => Promise<unknown>) => {
    afterResponseTasks.push(task);
  },
}));

const { getAdminUpdateUserDetailsInteractor, getEventService, getSendWelcomeAndDemoInteractor } = await import(
  "@/core/di"
);
const { PrismaCompanyRepo } = await import("@/features/company/prisma-company.repository");
const { EmailService } = await import("@/features/email/email.service");
const { PrismaUserRepo } = await import("@/features/user/prisma-user.repository");
const { RegisterUserInteractor } = await import("@/features/user/register/register-user.interactor");
const { runWithTenant, runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { runInTransaction } = await import("@/core/decorators/transaction-runner");
const { prisma } = await import("@/prisma/db");
const { createTestWorkspaceRegistration } = await import("@/tests/helpers/workspace-registration");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const DAY = 24 * 60 * 60 * 1000;
const companyIds: string[] = [];
const authUserIds: string[] = [];
const send = vi.spyOn(EmailService.prototype, "send");

beforeEach(() => {
  afterResponseTasks.length = 0;
  send.mockReset().mockResolvedValue(true);
});

afterAll(async () => {
  await runWithoutTenant(async () => {
    await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
    await prisma.authUser.deleteMany({ where: { id: { in: authUserIds } } });
  });
});

const dailyJob = () => getSendWelcomeAndDemoInteractor().invoke();

async function afterTheResponse() {
  await Promise.all(afterResponseTasks.splice(0).map((task) => task()));
}

function mailsTo(email: string) {
  return send.mock.calls.map(([mail]) => mail as OutgoingMail).filter((mail) => mail.to === email);
}

async function login(emailVerified = true) {
  const id = `auth-welcome-${randomUUID()}`;
  const email = `welcome-${randomUUID()}@example.invalid`;
  authUserIds.push(id);
  await runWithoutTenant(() => prisma.authUser.create({ data: { id, name: "Ada Owner", email, emailVerified } }));
  return { id, email };
}

async function saveOwnProfile(owner: { id: string; email: string }) {
  const interactor = new RegisterUserInteractor(
    { sendNewUserNotificationEmail: () => Promise.resolve() } as never,
    new PrismaUserRepo(new PermissionService(), new PrismaBillingUsageRepo()),
    getEventService(),
    {
      resolveAccountState: () =>
        Promise.resolve({
          state: "unregistered",
          sessionUser: { createdAt: new Date(0), email: owner.email, emailVerified: true, id: owner.id },
          user: null,
          emailVerified: true,
          legalStatus: null,
          subscription: null,
        }),
    } as never,
    new PrismaCompanyRepo(new PrismaBillingUsageRepo()),
    createTestWorkspaceRegistration(),
  );
  const result = await interactor.invoke(
    { email: owner.email, firstName: "Ada", lastName: "Owner", agreeToTerms: true, avatarUrl: null },
    { target: { type: "createCompany" } },
  );
  const [user] = await membershipsOf(owner.email);
  if (user) companyIds.push(user.companyId);
  return result;
}

function membershipsOf(email: string) {
  return runWithoutTenant(() =>
    prisma.user.findMany({
      where: { email },
      include: { company: { select: { slug: true } } },
      orderBy: { createdAt: "asc" },
    }),
  );
}

async function workspace(
  subscription: { status: SubscriptionStatus; trialEndDate?: Date } = { status: "trial" },
): Promise<{ companyId: string; roleId: string; slug: string; admin: TenantUser }> {
  const companyId = randomUUID();
  const roleId = randomUUID();
  companyIds.push(companyId);
  const slug = await runWithoutTenant(async () => {
    const company = await prisma.company.create({ data: { id: companyId, name: "Bergmann Steuern" } });
    await prisma.subscription.create({ data: { companyId, plan: "pro", ...subscription } });
    await prisma.userRole.create({ data: { id: roleId, companyId, name: "System", isSystemRole: true } });
    return company.slug;
  });
  const adminId = await member({ companyId, roleId }, `admin-${randomUUID()}@example.invalid`);
  const admin = createMockUser({ id: adminId, companyId, roleId });
  return { companyId, roleId, slug, admin: { ...admin, role: admin.role && { ...admin.role, id: roleId } } };
}

async function member(
  target: { companyId: string; roleId: string },
  email: string,
  state: { status?: Status; leftAt?: Date } = {},
) {
  const user = await runWithoutTenant(() =>
    prisma.user.create({
      data: {
        companyId: target.companyId,
        roleId: target.roleId,
        email,
        firstName: "Jonas",
        lastName: "Member",
        displayLanguage: "de",
        status: "active",
        ...state,
      },
    }),
  );
  return user.id;
}

describeDatabase("welcome email on PostgreSQL", { timeout: 120_000 }, () => {
  it("goes out once after the owner saved the profile and opens the new workspace", async () => {
    const owner = await login();

    await expect(saveOwnProfile(owner)).resolves.toEqual({ ok: true, data: { redirectTo: "/onboarding/wizard" } });
    expect(mailsTo(owner.email)).toEqual([]);

    await afterTheResponse();
    const [mail, ...others] = mailsTo(owner.email);
    expect(others).toEqual([]);
    expect(mail).toMatchObject({
      subject: "Welcome to Customermates",
      deduplicationKey: `trial-welcome/${owner.email}`,
    });
    const [user] = await membershipsOf(owner.email);
    const address = `http://localhost:4000/en/w/${user.company.slug}/dashboard`;
    await expect(render(mail.react)).resolves.toContain(`href="${address}"`);
    await expect(render(mail.react, { plainText: true })).resolves.toContain(address);

    await dailyJob();
    expect(mailsTo(owner.email)).toHaveLength(1);
  });

  it.each([
    ["fails", () => send.mockRejectedValue(new Error("provider timeout"))],
    ["is refused", () => send.mockResolvedValue(false)],
  ])("keeps the saved profile when the mail %s, and the daily job sends it later", async (_how, breakMail) => {
    const owner = await login();
    breakMail();

    await expect(saveOwnProfile(owner)).resolves.toMatchObject({ ok: true });
    await afterTheResponse();
    expect(mailsTo(owner.email)).toHaveLength(1);
    expect((await membershipsOf(owner.email))[0].welcomeEmailSentAt).toBeNull();

    send.mockReset().mockResolvedValue(true);
    await dailyJob();
    await dailyJob();
    expect(mailsTo(owner.email)).toHaveLength(1);
    expect((await membershipsOf(owner.email))[0].welcomeEmailSentAt).not.toBeNull();
  });

  it("leaves an invited colleague alone while they wait and welcomes them once they are let in", async () => {
    const team = await workspace();
    const colleague = await login();
    const userId = await member(team, colleague.email, { status: "pendingAuthorization" });

    await dailyJob();
    await getSendWelcomeAndDemoInteractor().invoke({ userId });
    expect(mailsTo(colleague.email)).toEqual([]);

    const approved = await runWithTenant(team.admin, () =>
      getAdminUpdateUserDetailsInteractor().invoke({ userId, status: "active" }),
    );
    expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true });
    expect(mailsTo(colleague.email)).toEqual([]);

    await afterTheResponse();
    await dailyJob();
    const mails = mailsTo(colleague.email);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe("Willkommen bei Customermates");
    await expect(render(mails[0].react)).resolves.toContain(`href="http://localhost:4000/de/w/${team.slug}/dashboard"`);
  });

  it("waits until the address is confirmed", async () => {
    const team = await workspace();
    const colleague = await login(false);
    const userId = await member(team, colleague.email.toUpperCase());

    await getSendWelcomeAndDemoInteractor().invoke({ userId });
    await dailyJob();
    expect(mailsTo(colleague.email.toUpperCase())).toEqual([]);

    await runWithoutTenant(() =>
      prisma.authUser.update({ where: { id: colleague.id }, data: { emailVerified: true } }),
    );
    await dailyJob();
    expect(mailsTo(colleague.email.toUpperCase())).toHaveLength(1);
  });

  it("goes to nobody who left, is inactive or whose workspace is not on trial", async () => {
    const trial = await workspace();
    const paying = await workspace({ status: "active" });
    const ended = await workspace({ status: "trial", trialEndDate: new Date(Date.now() - DAY) });
    const cases = [
      { target: trial, state: { status: "inactive" as const, leftAt: new Date() } },
      { target: trial, state: { status: "active" as const, leftAt: new Date() } },
      { target: trial, state: { status: "inactive" as const } },
      { target: paying, state: {} },
      { target: ended, state: {} },
    ];

    for (const { target, state } of cases) {
      const { email } = await login();
      const userId = await member(target, email, state);
      await getSendWelcomeAndDemoInteractor().invoke({ userId });
      await dailyJob();
      expect(mailsTo(email), JSON.stringify(state)).toEqual([]);
    }
  });

  it("is sent once when the immediate mail and the daily job run at the same time", async () => {
    const team = await workspace();
    const colleague = await login();
    const userId = await member(team, colleague.email);

    await Promise.all([
      getSendWelcomeAndDemoInteractor().invoke({ userId }),
      dailyJob(),
      getSendWelcomeAndDemoInteractor().invoke({ userId }),
      dailyJob(),
    ]);

    expect(mailsTo(colleague.email)).toHaveLength(1);
  });

  it("sends nothing when the approval is rolled back", async () => {
    const team = await workspace();
    const colleague = await login();
    const userId = await member(team, colleague.email, { status: "pendingAuthorization" });

    await expect(
      runWithTenant(team.admin, () =>
        runInTransaction(async () => {
          const approved = await getAdminUpdateUserDetailsInteractor().invoke({ userId, status: "active" });
          expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true });
          throw new Error("rolled back");
        }),
      ),
    ).rejects.toThrow("rolled back");

    expect(afterResponseTasks).toEqual([]);
    expect((await membershipsOf(colleague.email))[0].status).toBe("pendingAuthorization");
  });

  it("is sent once when a login is let into two workspaces at the same time", async () => {
    const colleague = await login();
    const userIds = [
      await member(await workspace(), colleague.email),
      await member(await workspace(), colleague.email.toUpperCase()),
    ];

    await Promise.all(userIds.map((userId) => getSendWelcomeAndDemoInteractor().invoke({ userId })));

    const mails = [...mailsTo(colleague.email), ...mailsTo(colleague.email.toUpperCase())];
    expect(mails).toHaveLength(1);
  });

  it("comes with the daily job when the mail about the first of two workspaces failed", async () => {
    const colleague = await login();
    const firstUserId = await member(await workspace(), colleague.email);
    const secondUserId = await member(await workspace(), colleague.email);
    send.mockImplementationOnce(async () => {
      await getSendWelcomeAndDemoInteractor().invoke({ userId: secondUserId });
      return false;
    });

    await getSendWelcomeAndDemoInteractor().invoke({ userId: firstUserId });
    expect(mailsTo(colleague.email)).toHaveLength(1);
    expect((await membershipsOf(colleague.email)).map((user) => user.welcomeEmailSentAt)).toEqual([null, null]);

    await dailyJob();
    await dailyJob();
    expect(mailsTo(colleague.email)).toHaveLength(2);
  });

  it("welcomes a login with several workspaces once, about their oldest membership", async () => {
    const first = await workspace();
    const second = await workspace();
    const colleague = await login();
    await member(first, colleague.email);
    const secondUserId = await member(second, colleague.email);

    await dailyJob();
    await getSendWelcomeAndDemoInteractor().invoke({ userId: secondUserId });

    const mails = mailsTo(colleague.email);
    expect(mails).toHaveLength(1);
    await expect(render(mails[0].react)).resolves.toContain(`/de/w/${first.slug}/dashboard"`);
  });
});
