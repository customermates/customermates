import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

vi.mock("@/env", () => ({
  env: {
    APP_MODE: "cloud",
    BASE_URL: "http://127.0.0.1:4000",
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: "test",
  },
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

const { prisma } = await import("@/prisma/db");
const { runWithoutTenant } = await import("@/core/decorators/tenant-context");
const { createRestRouteWorkspace } = await import("@/tests/helpers/rest-route-workspace");
const { PrismaPublicFormRepo } = await import("../prisma-public-form.repository");
const { PUBLIC_FORM_SUBMISSION_RETENTION_DAYS, PrunePublicFormSubmissionsInteractor } = await import(
  "../prune-public-form-submissions.interactor"
);
const { createConfig } = await import("./public-form-fixtures");

const describeDatabase = getLocalDatabaseTestUrl() ? describe : describe.skip;
const cleanups: Array<() => Promise<unknown>> = [];

afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
});

const DAY_MS = 86_400_000;

describeDatabase("pruning public form submissions", { timeout: 60_000 }, () => {
  it("deletes submissions past the retention window, keeps the form counter and the newer rows", async () => {
    const w = await createRestRouteWorkspace();
    cleanups.push(w.cleanup);
    const now = new Date("2026-11-16T09:00:00.000Z");
    const at = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const form = await runWithoutTenant(() =>
      prisma.publicForm.create({
        data: {
          companyId: w.companyId,
          typeId: w.id("organization"),
          name: "Contact",
          createdById: w.admin.id,
          config: createConfig() as never,
          submissionCount: 3,
        },
      }),
    );
    const submit = (age: number) =>
      runWithoutTenant(() =>
        prisma.publicFormSubmission.create({
          data: { companyId: w.companyId, formId: form.id, outcome: "created", ipHash: "hash", createdAt: at(age) },
        }),
      );
    const expired = await submit(PUBLIC_FORM_SUBMISSION_RETENTION_DAYS + 1);
    const kept = await submit(PUBLIC_FORM_SUBMISSION_RETENTION_DAYS - 1);
    const fresh = await submit(0);

    const repo = new PrismaPublicFormRepo();
    const pruned = await runWithoutTenant(() => new PrunePublicFormSubmissionsInteractor(repo).invoke({ now }));

    expect(pruned).toEqual({ pruned: 1 });
    const left = await runWithoutTenant(() =>
      prisma.publicFormSubmission.findMany({ where: { formId: form.id }, select: { id: true } }),
    );
    expect(left.map((row) => row.id).sort()).toEqual([kept.id, fresh.id].sort());
    expect(expired.id).not.toBe(kept.id);
    expect(await runWithoutTenant(() => prisma.publicForm.findUniqueOrThrow({ where: { id: form.id } }))).toMatchObject(
      {
        submissionCount: 3,
      },
    );
  });
});

describeDatabase("failed public form submissions", { timeout: 60_000 }, () => {
  it("keeps a failed submission for the owner without counting it as a submission or against the monthly limit", async () => {
    const w = await createRestRouteWorkspace();
    cleanups.push(w.cleanup);
    const form = await runWithoutTenant(() =>
      prisma.publicForm.create({
        data: {
          companyId: w.companyId,
          typeId: w.id("organization"),
          name: "Contact",
          createdById: w.admin.id,
          config: createConfig() as never,
        },
      }),
    );
    const repo = new PrismaPublicFormRepo();
    const since = new Date(Date.now() - DAY_MS);
    const failed = { id: randomUUID(), formId: form.id, personRecordId: null, ipHash: "hash", locale: "de" };

    const id = randomUUID();
    const send = () =>
      w.as(w.admin, () =>
        repo.recordSubmission({
          id,
          formId: form.id,
          outcome: "created",
          recordId: null,
          personRecordId: null,
          ipHash: "hash",
          locale: null,
          consent: null,
          answers: null,
        }),
      );
    expect(await w.as(w.admin, () => repo.hasSubmission(form.id, id))).toBe(false);
    expect([await send(), await send()], "the same submission counts once").toEqual([true, false]);
    expect(await w.as(w.admin, () => repo.hasSubmission(form.id, id))).toBe(true);
    expect(await w.as(w.admin, () => repo.hasSubmission(randomUUID(), id))).toBe(false);
    await w.as(w.admin, () => repo.recordFailedSubmission(failed));
    await w.as(w.admin, () => repo.recordFailedSubmission(failed));

    expect(await w.as(w.admin, () => repo.countSubmissionsSince(since))).toBe(1);
    expect(await w.as(w.admin, () => repo.countFormSubmissionsSince(form.id, since, "hash"))).toBe(2);
    const failures = await w.as(w.admin, () => repo.failedSubmissionsSince(form.id, since));
    expect(failures.count).toBe(1);
    expect(failures.lastAt).toBeInstanceOf(Date);
    expect(await w.as(w.admin, () => repo.failedSubmissionsSince(form.id, new Date(Date.now() + DAY_MS)))).toEqual({
      count: 0,
      lastAt: null,
    });
    expect(await runWithoutTenant(() => prisma.publicForm.findUniqueOrThrow({ where: { id: form.id } }))).toMatchObject(
      { submissionCount: 1 },
    );
    expect(typeof (await w.as(w.admin, () => repo.workspaceName()))).not.toBe("undefined");
  });
});

describeDatabase("the member a public form runs as", { timeout: 60_000 }, () => {
  const createForm = (w: Awaited<ReturnType<typeof createRestRouteWorkspace>>, createdById: string) =>
    runWithoutTenant(() =>
      prisma.publicForm.create({
        data: {
          companyId: w.companyId,
          typeId: w.id("organization"),
          name: "Contact",
          createdById,
          config: createConfig() as never,
        },
      }),
    );
  const formExists = (id: string) => runWithoutTenant(() => prisma.publicForm.count({ where: { id } }));

  it("keeps the form when its member row is removed: the removal is refused until the form is handed over", async () => {
    const w = await createRestRouteWorkspace();
    cleanups.push(w.cleanup);
    const form = await createForm(w, w.member.id);
    const removeMember = () => runWithoutTenant(() => prisma.user.delete({ where: { id: w.member.id } }));

    await expect(removeMember()).rejects.toThrow();
    expect(await formExists(form.id)).toBe(1);

    const moved = await runWithoutTenant(() =>
      new PrismaPublicFormRepo().reassignCreatorUnscoped({
        companyId: w.companyId,
        fromUserIds: [w.member.id],
        toUserId: w.admin.id,
      }),
    );
    expect(moved).toBe(1);
    await expect(removeMember()).resolves.toMatchObject({ id: w.member.id });
    expect(await formExists(form.id)).toBe(1);
  });

  it("refuses a member of another workspace as the member a form runs as", async () => {
    const w = await createRestRouteWorkspace();
    const other = await createRestRouteWorkspace();
    cleanups.push(w.cleanup, other.cleanup);
    const form = await createForm(w, w.admin.id);

    await expect(createForm(other, w.admin.id)).rejects.toThrow();
    await expect(
      runWithoutTenant(() =>
        prisma.publicForm.update({ where: { id: form.id }, data: { createdById: other.admin.id } }),
      ),
    ).rejects.toThrow();
  });

  it("still deletes a whole workspace with its members and forms", async () => {
    const w = await createRestRouteWorkspace();
    const form = await createForm(w, w.member.id);

    await w.cleanup();

    expect(await formExists(form.id)).toBe(0);
    expect(await runWithoutTenant(() => prisma.user.count({ where: { id: w.member.id } }))).toBe(0);
  });
});

describeDatabase("the index the daily prune of form submissions uses", { timeout: 60_000 }, () => {
  it("exists on the creation time alone", async () => {
    const rows = await runWithoutTenant(
      () =>
        prisma.$queryRaw<
          Array<{ indexdef: string }>
        >`SELECT indexdef FROM pg_indexes WHERE tablename = 'PublicFormSubmission' AND indexname = 'PublicFormSubmission_createdAt_idx'`,
    );

    expect(rows.map((row) => row.indexdef)).toEqual([expect.stringContaining('("createdAt")')]);
  });
});

describeDatabase("duplicate public form submissions", { timeout: 60_000 }, () => {
  it("stores what a duplicate answered and lists the duplicates of one form, newest first, with the existing record", async () => {
    const w = await createRestRouteWorkspace();
    const other = await createRestRouteWorkspace();
    cleanups.push(w.cleanup, other.cleanup);
    const existing = await w.create("organization", "organization.name", "Acme");
    const form = await runWithoutTenant(() =>
      prisma.publicForm.create({
        data: {
          companyId: w.companyId,
          typeId: w.id("organization"),
          name: "Contact",
          createdById: w.admin.id,
          config: createConfig() as never,
        },
      }),
    );
    const repo = new PrismaPublicFormRepo();
    const base = { formId: form.id, personRecordId: null, ipHash: "hash", locale: null, consent: null };
    const answers = [
      { fieldId: null, label: "Email", value: "ada@example.com" },
      { fieldId: randomUUID(), label: "Message", value: "Please call me back" },
    ];
    const older = randomUUID();
    const newer = randomUUID();

    await w.as(w.admin, () =>
      repo.recordSubmission({ ...base, id: older, outcome: "duplicate", recordId: existing.recordId, answers }),
    );
    await w.as(w.admin, () =>
      repo.recordSubmission({ ...base, id: newer, outcome: "duplicate", recordId: existing.recordId, answers: [] }),
    );
    await w.as(w.admin, () =>
      repo.recordSubmission({ ...base, id: randomUUID(), outcome: "created", recordId: null, answers: null }),
    );
    await runWithoutTenant(() =>
      prisma.publicFormSubmission.update({ where: { id: older }, data: { createdAt: new Date(Date.now() - 60_000) } }),
    );
    const since = new Date(Date.now() - DAY_MS);

    const listed = await w.as(w.admin, () => repo.duplicateSubmissionsSince(form.id, since, 20));
    const firstOnly = await w.as(w.admin, () => repo.duplicateSubmissionsSince(form.id, since, 1));

    expect(listed.count).toBe(2);
    expect(listed.items.map((item) => item.id)).toEqual([newer, older]);
    expect(listed.items[1]).toMatchObject({ recordId: existing.recordId, answers });
    expect(listed.items[0].answers).toEqual([]);
    expect(firstOnly).toMatchObject({ count: 2, items: [{ id: newer }] });
    expect(
      await w.as(w.admin, () => repo.duplicateSubmissionsSince(form.id, new Date(Date.now() + DAY_MS), 20)),
    ).toEqual({ count: 0, items: [] });
    expect(await other.as(other.admin, () => repo.duplicateSubmissionsSince(form.id, since, 20))).toEqual({
      count: 0,
      items: [],
    });
    expect(await w.as(w.admin, () => repo.countSubmissionsSince(since))).toBe(3);
  });
});
