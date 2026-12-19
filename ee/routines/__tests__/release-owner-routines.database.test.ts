import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createTestAutomationRuleRepo,
  createTestRoutineRepo,
  createTestWebhookOwnerGuard,
} from "@/tests/helpers/record-delivery";
import { ReconcileRoutineRunsInteractor } from "../reconcile-routine-runs.interactor";
import { ReleaseOwnerRoutinesInteractor } from "../release-owner-routines.interactor";
import { getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";

const databaseUrl = getLocalDatabaseTestUrl();
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("releasing the routines of an unavailable owner", () => {
  const client = new Client({ connectionString: databaseUrl ?? undefined });
  const companyId = randomUUID();
  const ownerId = randomUUID();
  const otherOwnerId = randomUUID();
  const ownedRoutineId = randomUUID();
  const otherRoutineId = randomUUID();
  const queuedRunId = randomUUID();
  const runningRunId = randomUUID();
  const finishedRunId = randomUUID();
  const otherRunId = randomUUID();
  const foreignCompanyId = randomUUID();
  const ownedRuleId = randomUUID();
  const otherRuleId = randomUUID();
  const foreignRuleId = randomUUID();
  const ownedWebhookId = randomUUID();
  const recordOwnedWebhookId = randomUUID();
  const otherWebhookId = randomUUID();

  async function insertWebhook(id: string, owner: string) {
    await client.query(
      `INSERT INTO "Webhook" ("id", "companyId", "ownerUserId", "url", "events", "updatedAt")
       VALUES ($1, $2, $3, 'https://hooks.example.com/owner', ARRAY['record.created'], CURRENT_TIMESTAMP)`,
      [id, companyId, owner],
    );
  }

  async function insertRule(id: string, owner: string, company = companyId) {
    await client.query(
      `INSERT INTO "AutomationRule" ("id", "companyId", "ownerUserId", "name", "triggerKind", "trigger", "effects", "updatedAt")
       VALUES ($1, $2, $3, 'Rule', 'messageReceived'::"AutomationTriggerKind", '{"kind":"messageReceived","channel":"any"}', '[]', CURRENT_TIMESTAMP)`,
      [id, company, owner],
    );
  }

  async function insertRoutine(id: string, owner: string) {
    await client.query(
      `INSERT INTO "Routine" ("id", "companyId", "ownerUserId", "name", "prompt", "enabled", "triggerKind", "nextRunAt", "updatedAt")
       VALUES ($1, $2, $3, 'Routine', 'Summarise.', TRUE, 'schedule'::"RoutineTriggerKind", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [id, companyId, owner],
    );
  }

  async function insertRun(id: string, routine: string, executor: string, status: string) {
    await client.query(
      `INSERT INTO "RoutineRun"
         ("id", "companyId", "routineId", "executedByUserId", "executedByName", "status", "triggerKind",
          "scheduledFor", "updatedAt")
       VALUES ($1, $2, $3, $4, 'Owner', $5::"RoutineRunStatus", 'schedule'::"RoutineTriggerKind",
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [id, companyId, routine, executor, status],
    );
  }

  beforeAll(async () => {
    await client.connect();
    await client.query(
      'INSERT INTO "Company" ("id", "updatedAt") VALUES ($1, CURRENT_TIMESTAMP), ($2, CURRENT_TIMESTAMP)',
      [companyId, foreignCompanyId],
    );
    for (const id of [ownerId, otherOwnerId]) {
      await client.query(
        'INSERT INTO "User" ("id", "email", "firstName", "lastName", "companyId", "updatedAt") VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)',
        [id, `${id}@example.com`, "Person", "Example", companyId],
      );
    }

    await insertRoutine(ownedRoutineId, ownerId);
    await insertRoutine(otherRoutineId, otherOwnerId);
    await client.query('UPDATE "Routine" SET "pausedByPlanAt" = CURRENT_TIMESTAMP WHERE "id" = $1', [ownedRoutineId]);
    for (const [id, owner] of [
      [ownedRoutineId, ownerId],
      [otherRoutineId, otherOwnerId],
    ]) {
      await client.query(
        `INSERT INTO "RecordEventSubscription" ("companyId", id, kind, "ownerUserId", "typeId", events, "changedFieldIds")
         VALUES ($1, $2, 'routine', $3, NULL, ARRAY['record.created'], ARRAY[]::text[])`,
        [companyId, id, owner],
      );
    }
    await insertRun(queuedRunId, ownedRoutineId, ownerId, "queued");
    await insertRun(runningRunId, ownedRoutineId, ownerId, "running");
    await insertRun(finishedRunId, ownedRoutineId, ownerId, "succeeded");
    await insertRun(otherRunId, otherRoutineId, otherOwnerId, "queued");

    await insertRule(ownedRuleId, ownerId);
    await insertRule(otherRuleId, otherOwnerId);
    await insertRule(foreignRuleId, ownerId, foreignCompanyId);

    await insertWebhook(ownedWebhookId, ownerId);
    await insertWebhook(recordOwnedWebhookId, otherOwnerId);
    await insertWebhook(otherWebhookId, otherOwnerId);
    await client.query(
      `INSERT INTO "RecordEventSubscription" ("companyId", id, kind, "ownerUserId", "typeId", events, "changedFieldIds")
       VALUES ($1, $2, 'webhook', $3, NULL, ARRAY['record.created'], ARRAY[]::text[])`,
      [companyId, recordOwnedWebhookId, ownerId],
    );

    const repo = createTestRoutineRepo();
    await new ReleaseOwnerRoutinesInteractor(
      repo,
      new ReconcileRoutineRunsInteractor(repo),
      createTestAutomationRuleRepo(),
      { revokeOfMember: () => Promise.resolve(0) },
      createTestWebhookOwnerGuard(),
    ).invoke({
      companyId,
      ownerUserId: ownerId,
    });
  });

  afterAll(async () => {
    await client.query('DELETE FROM "RecordEventSubscription" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "AutomationRule" WHERE "companyId" = ANY($1)', [[companyId, foreignCompanyId]]);
    await client.query('DELETE FROM "Webhook" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "RoutineRun" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "Routine" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "User" WHERE "companyId" = $1', [companyId]);
    await client.query('DELETE FROM "Company" WHERE "id" = ANY($1)', [[companyId, foreignCompanyId]]);
    await client.end();
  });

  async function rule(id: string) {
    const { rows } = await client.query('SELECT "enabled", "disabledReason" FROM "AutomationRule" WHERE "id" = $1', [
      id,
    ]);
    return rows[0];
  }

  async function routine(id: string) {
    const { rows } = await client.query(
      'SELECT "enabled", "nextRunAt", "disabledReason" FROM "Routine" WHERE "id" = $1',
      [id],
    );
    return rows[0];
  }

  async function run(id: string) {
    const { rows } = await client.query('SELECT "status", "error" FROM "RoutineRun" WHERE "id" = $1', [id]);
    return rows[0];
  }

  it("disables the owner's routines and records why", async () => {
    expect(await routine(ownedRoutineId)).toEqual({
      enabled: false,
      nextRunAt: null,
      disabledReason: "ownerUnavailable",
    });
  });

  it("stops the owner's record-event subscriptions and forgets a plan pause, so a plan resume does not restart them", async () => {
    const { rows } = await client.query<{ id: string; enabled: boolean }>(
      'SELECT id, enabled FROM "RecordEventSubscription" WHERE "companyId" = $1 ORDER BY id',
      [companyId],
    );
    expect(Object.fromEntries(rows.map((row) => [row.id, row.enabled]))).toEqual({
      [ownedRoutineId]: false,
      [otherRoutineId]: true,
      [recordOwnedWebhookId]: false,
    });
    const paused = await client.query('SELECT "pausedByPlanAt" FROM "Routine" WHERE "id" = $1', [ownedRoutineId]);
    expect(paused.rows[0]).toEqual({ pausedByPlanAt: null });
  });

  it("blocks the runs that were still queued or running", async () => {
    expect(await run(queuedRunId)).toEqual({ status: "blocked", error: "ownerUnavailable" });
    expect(await run(runningRunId)).toEqual({ status: "blocked", error: "ownerUnavailable" });
  });

  it("leaves a run that already reached a terminal state alone", async () => {
    expect(await run(finishedRunId)).toEqual({ status: "succeeded", error: null });
  });

  it("touches nothing belonging to another owner", async () => {
    expect(await routine(otherRoutineId)).toMatchObject({ enabled: true, disabledReason: null });
    expect(await run(otherRunId)).toEqual({ status: "queued", error: null });
  });

  it("switches off the owner's automation rules and records why", async () => {
    expect(await rule(ownedRuleId)).toEqual({ enabled: false, disabledReason: "ownerInactive" });
  });

  it("pauses the webhooks the owner owns or gives record access to, with the reason the webhook list renders", async () => {
    const { rows } = await client.query<{ id: string; enabled: boolean; pausedReason: string | null }>(
      'SELECT id, enabled, "pausedReason" FROM "Webhook" WHERE "companyId" = $1',
      [companyId],
    );
    expect(Object.fromEntries(rows.map((row) => [row.id, [row.enabled, row.pausedReason]]))).toEqual({
      [ownedWebhookId]: [false, "ownerInactive"],
      [recordOwnedWebhookId]: [false, "ownerInactive"],
      [otherWebhookId]: [true, null],
    });
  });

  it("leaves the automation rules of another owner and of another workspace alone", async () => {
    expect(await rule(otherRuleId)).toEqual({ enabled: true, disabledReason: null });
    expect(await rule(foreignRuleId)).toEqual({ enabled: true, disabledReason: null });
  });
});
