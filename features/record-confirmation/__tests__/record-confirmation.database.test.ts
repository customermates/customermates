import type * as recordActions from "@/app/[locale]/(protected)/w/[workspace]/records/actions";
import type * as container from "@/core/di";
import type * as tenantContext from "@/core/decorators/tenant-context";
import type { ConfigurationChange } from "@/features/records/configuration.schema";
import type { SoftwarePasskey } from "@/tests/helpers/software-passkey";
import type { TenantUser } from "@/features/user/user.schema";

import { randomUUID } from "node:crypto";

import { serializeSignedCookie } from "better-call";
import { NextRequest } from "next/server";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { DAY_MS, MINUTE_MS } from "@/core/utils/date";
import { TRASH_RETENTION_DAYS } from "@/features/trash/trash-retention";
import { createApiKeyTenant } from "@/tests/helpers/api-key-tenant-fixture";
import { bindFixtureCredentials } from "@/tests/helpers/bind-fixture-credentials";
import { describeDatabase, getLocalDatabaseTestUrl } from "@/tests/helpers/database-test";
import { createMockUser } from "@/tests/helpers/mock-user";
import { createSoftwarePasskey } from "@/tests/helpers/software-passkey";

const requestContext = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(requestContext.headers),
  cookies: () =>
    Promise.resolve({ get: () => undefined, getAll: () => [], set: () => undefined, delete: () => undefined }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: () => Promise.resolve("en"),
  getTranslations: () => {
    const translate = (key: string) => key;
    return Promise.resolve(Object.assign(translate, { raw: translate }));
  },
}));

import { POST as readActivities } from "@/app/api/v1/records/activities/route";
import { POST as mutateOverRest } from "@/app/api/v1/records/mutate/route";

const ORIGIN = "http://localhost:4000";
const EXPIRED_MS = 16 * MINUTE_MS;

type Person = { user: TenantUser; authUserId: string; apiKey: string };
type Browser = { person: Person; sessionId: string; cookie: string };
type HistoryItem = {
  event: string;
  actor: { email: string; via?: { kind: string } };
  changes: { confirmation?: { at: string; userId: string; passkeyId: string; fieldIds: string[] } };
};

describeDatabase("confirming a chosen value with a passkey on PostgreSQL", { timeout: 240_000 }, () => {
  const client = new Client({ connectionString: getLocalDatabaseTestUrl() ?? undefined });
  let tenant: Awaited<ReturnType<typeof createApiKeyTenant>>;
  let di: typeof container;
  let runWithTenant: typeof tenantContext.runWithTenant;
  let mutateRecordAction: typeof recordActions.mutateRecordAction;
  let id: (key: string) => string;
  let revision: number;
  let secret: string;
  let owner: Person;
  let colleague: Person;

  beforeAll(async () => {
    await client.connect();
    tenant = await createApiKeyTenant(client, [
      { label: "owner", systemRole: true },
      { label: "colleague", systemRole: true },
    ]);
    await bindFixtureCredentials(client, [tenant.companyId]);

    di = await import("@/core/di");
    ({ mutateRecordAction } = await import("@/app/[locale]/(protected)/w/[workspace]/records/actions"));
    const { auth } = await import("@/features/auth/better-auth");
    secret = (await auth.$context).secret;
    const { runWithoutTenant, ...context } = await import("@/core/decorators/tenant-context");
    ({ runWithTenant } = context);
    const { prisma } = await import("@/prisma/db");
    const { runInTransaction } = await import("@/core/decorators/transaction-runner");
    const { createCrmPreset, presetId } = await import("@/features/records/crm-preset");
    const { createTestRecordRepo, preloadTestRecordRepo } = await import("@/tests/helpers/record-repository");
    await preloadTestRecordRepo();
    id = (key) => presetId(tenant.companyId, key);

    [owner, colleague] = await Promise.all(
      tenant.members.map(async ({ userId, apiKey }) => {
        const { role, ...user } = await runWithoutTenant(() =>
          prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { role: true } }),
        );
        const login = await client.query<{ id: string }>('SELECT "id" FROM "AuthUser" WHERE "email" = $1', [
          user.email,
        ]);
        return {
          user: createMockUser({ ...user, role: { ...role, permissions: [] } } as Partial<TenantUser>),
          authUserId: login.rows[0].id,
          apiKey,
        };
      }),
    );

    const repo = createTestRecordRepo();
    await runWithTenant(owner.user, () =>
      runInTransaction(() => repo.saveModel(createCrmPreset(tenant.companyId), owner.user.id), { timeout: 30_000 }),
    );
    revision = (
      await runWithoutTenant(() =>
        prisma.recordSchemaState.findUniqueOrThrow({ where: { companyId: tenant.companyId } }),
      )
    ).revision;
  }, 180_000);

  beforeEach(async () => {
    await client.query('DELETE FROM "RecordConfirmationRule" WHERE "companyId" = $1', [tenant.companyId]);
    await client.query('DELETE FROM "AuthSession" WHERE "userId" = ANY($1)', [
      [owner.authUserId, colleague.authUserId],
    ]);
    await client.query('DELETE FROM "Passkey" WHERE "authUserId" = ANY($1)', [
      [owner.authUserId, colleague.authUserId],
    ]);
  });

  afterAll(async () => {
    await tenant?.remove();
    await client.end();
  });

  async function signIn(person: Person, signedInAt = new Date()): Promise<Browser> {
    const sessionId = randomUUID();
    const token = randomUUID().replaceAll("-", "");
    await client.query(
      'INSERT INTO "AuthSession" ("id", "token", "userId", "expiresAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)',
      [sessionId, token, person.authUserId, new Date(Date.now() + 60 * MINUTE_MS), signedInAt],
    );
    const cookie = (await serializeSignedCookie("app.session_token", token, secret)).split(";")[0];
    return { person, sessionId, cookie };
  }

  function inBrowser<T>(browser: Browser, run: () => Promise<T>): Promise<T> {
    requestContext.headers = new Headers({ cookie: browser.cookie });
    return runWithTenant(browser.person.user, run);
  }

  async function addPasskey(browser: Browser, passkey: SoftwarePasskey, name = "Phone") {
    const options = await inBrowser(browser, () => di.getStartPasskeyRegistrationInteractor().invoke({ name }));
    if (!options.ok) return options;
    return inBrowser(browser, () =>
      di.getFinishPasskeyRegistrationInteractor().invoke({ name, response: passkey.register(options.data) }),
    );
  }

  async function confirmationOptions(browser: Browser) {
    const options = await inBrowser(browser, () => di.getStartPasskeyConfirmationInteractor().invoke());
    if (!options.ok || !options.data) throw new Error("The login has no passkey to confirm with");
    return options.data;
  }

  async function confirm(browser: Browser, passkey: SoftwarePasskey) {
    const response = passkey.confirm(await confirmationOptions(browser));
    return inBrowser(browser, () => di.getFinishPasskeyConfirmationInteractor().invoke({ response }));
  }

  const wonDeals = () => ({
    typeId: id("deal"),
    fieldId: id("deal.stage"),
    optionId: id("deal.stage.won"),
  });

  async function protectedBrowser() {
    const browser = await signIn(owner);
    const passkey = createSoftwarePasskey({ origin: ORIGIN });
    const added = await addPasskey(browser, passkey);
    if (!added.ok) throw new Error(JSON.stringify(added));
    await addPasskey(browser, createSoftwarePasskey({ origin: ORIGIN }), "Laptop");
    const rule = await inBrowser(browser, () => di.getAddRecordConfirmationRuleInteractor().invoke(wonDeals()));
    if (!rule.ok) throw new Error(JSON.stringify(rule));
    return { browser, passkey, passkeyId: added.data.id, ruleId: rule.data.id };
  }

  const createDeal = (stage?: string) => ({
    mutation: {
      action: "create" as const,
      typeId: id("deal"),
      fields: [
        { fieldId: id("deal.name"), value: { kind: "text" as const, value: "Renewal" } },
        ...(stage
          ? [{ fieldId: id("deal.stage"), value: { kind: "select" as const, value: id(`deal.stage.${stage}`) } }]
          : []),
      ],
    },
    expectedRevision: revision,
    idempotencyKey: randomUUID(),
  });

  const moveDeal = (recordId: string, expectedVersion: number, stage: string) => ({
    mutation: {
      action: "update" as const,
      ref: { typeId: id("deal"), recordId },
      expectedVersion,
      fields: [{ fieldId: id("deal.stage"), value: { kind: "select" as const, value: id(`deal.stage.${stage}`) } }],
    },
    expectedRevision: revision,
    idempotencyKey: randomUUID(),
  });

  async function newDeal(browser: Browser, stage?: string): Promise<string> {
    const result = await inBrowser(browser, () => mutateRecordAction(createDeal(stage)));
    if (!result.ok || result.data.status !== "completed") throw new Error(JSON.stringify(result));
    return result.data.refs.find((ref) => ref.typeId === id("deal"))?.recordId as string;
  }

  const asksForPasskey = {
    ok: false,
    failure: { kind: "conflict", issues: [{ customCode: "recordConfirmationRequired" }] },
  };

  const refusedWith = (code: string) => ({ ok: false, error: { issues: [{ params: { error: code } }] } });

  function rest(path: string, headers: Record<string, string>, body: unknown) {
    requestContext.headers = new Headers({ "content-type": "application/json", ...headers });
    return new NextRequest(`${ORIGIN}/api/v1/${path}`, {
      method: "POST",
      headers: requestContext.headers,
      body: JSON.stringify(body),
    });
  }

  async function history(recordId: string): Promise<HistoryItem[]> {
    const response = await readActivities(
      rest(
        "records/activities",
        { "x-api-key": owner.apiKey },
        { scope: { records: [{ typeId: id("deal"), recordId }], typeIds: [] }, kinds: ["record"] },
      ),
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as { items: HistoryItem[] }).items;
  }

  it("asks for nothing and marks nothing while a workspace protects no value", async () => {
    const browser = await signIn(owner);

    const recordId = await newDeal(browser, "won");

    const [created] = await history(recordId);
    expect(created.event).toBe("record.created");
    expect(created.changes.confirmation).toBeUndefined();
  });

  it("refuses the protected value until the person confirms, then says in the history who confirmed and when", async () => {
    const { browser, passkey, passkeyId } = await protectedBrowser();
    const recordId = await newDeal(browser);
    const move = moveDeal(recordId, 1, "won");

    expect(await inBrowser(browser, () => mutateRecordAction(move))).toMatchObject(asksForPasskey);
    expect(await history(recordId)).toHaveLength(1);

    const before = Date.now();
    expect(await confirm(browser, passkey)).toEqual({ ok: true, data: true });
    expect(await inBrowser(browser, () => mutateRecordAction(move))).toMatchObject({ ok: true });

    const [updated, created] = await history(recordId);
    expect(created.changes.confirmation).toBeUndefined();
    expect(updated.actor.email).toBe(owner.user.email);
    expect(updated.changes.confirmation).toEqual({
      at: expect.any(String),
      userId: owner.user.id,
      passkeyId,
      fieldIds: [id("deal.stage")],
    });
    const at = new Date(updated.changes.confirmation?.at ?? 0).getTime();
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it("guards a new record and a change of several records the same way, and leaves other values alone", async () => {
    const { browser, passkey } = await protectedBrowser();

    expect(await inBrowser(browser, () => mutateRecordAction(createDeal("won")))).toMatchObject(asksForPasskey);
    const recordIds = [await newDeal(browser, "new"), await newDeal(browser, "qualified")];
    const moveAll = {
      mutation: {
        action: "updateMany" as const,
        targets: recordIds.map((recordId) => ({ ref: { typeId: id("deal"), recordId }, expectedVersion: 1 })),
        fields: moveDeal(recordIds[0], 1, "won").mutation.fields,
      },
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    };
    expect(await inBrowser(browser, () => mutateRecordAction(moveAll))).toMatchObject(asksForPasskey);

    await confirm(browser, passkey);
    expect(await inBrowser(browser, () => mutateRecordAction(moveAll))).toMatchObject({ ok: true });
    for (const recordId of recordIds) {
      const [updated] = await history(recordId);
      expect(updated.changes.confirmation?.fieldIds).toEqual([id("deal.stage")]);
    }
  });

  it("keeps the mark when a confirmed change is staged and finished in the background", async () => {
    const { browser, passkey, passkeyId } = await protectedBrowser();
    const recordId = await newDeal(browser);
    await confirm(browser, passkey);
    const { RecordWriteService } = await import("@/features/records/record-write.service");
    const { BackgroundTaskService } = await import("@/core/utils/background-task.service");
    const { unwindFailure } = await import("@/core/validation/failure-unwind");
    const { CustomErrorCode } = await import("@/core/validation/validation.types");
    const tooLarge = vi
      .spyOn(RecordWriteService.prototype, "apply")
      .mockRejectedValueOnce(unwindFailure(CustomErrorCode.recordCalculationBudget, "conflict"));
    const dispatched = vi.spyOn(BackgroundTaskService.prototype, "dispatch").mockResolvedValue();

    try {
      const staged = await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")));
      if (!staged.ok || staged.data.status !== "pending") throw new Error(JSON.stringify(staged));
      const { operationId } = staged.data;
      let done = false;
      for (let step = 0; step < 40 && !done; step++)
        done = (await runWithTenant(owner.user, () => di.getRecordOperationService().advance(operationId))).done;
      expect(done).toBe(true);
    } finally {
      tooLarge.mockRestore();
      dispatched.mockRestore();
    }

    const [updated] = await history(recordId);
    expect(updated.event).toBe("record.updated");
    expect(updated.changes.confirmation).toEqual({
      at: expect.any(String),
      userId: owner.user.id,
      passkeyId,
      fieldIds: [id("deal.stage")],
    });
  });

  it("does not ask again when the record already has the value", async () => {
    const { browser, passkey } = await protectedBrowser();
    await confirm(browser, passkey);
    const recordId = await newDeal(browser, "won");
    await client.query('UPDATE "PasskeySession" SET "confirmedAt" = NULL, "passkeyId" = NULL WHERE "sessionId" = $1', [
      browser.sessionId,
    ]);

    expect(await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject({
      ok: true,
    });
  });

  const readRevision = (browser: Browser) =>
    inBrowser(browser, async () => (await di.getRecordRepo().getModel()).revision);

  async function configure(browser: Browser, operations: ConfigurationChange["operations"]) {
    const result = await inBrowser(browser, () =>
      di
        .getApplyRecordConfigurationInteractor()
        .invoke({ operations, expectedRevision: revision, idempotencyKey: randomUUID() }),
    );
    if (!result.ok || result.data.status !== "completed") throw new Error(JSON.stringify(result));
    revision = await readRevision(browser);
    return result.data;
  }

  it("protects no further value of a field that takes several choices by now, and lets the first one go", async () => {
    const { browser, passkey } = await protectedBrowser();
    const [fieldId, first, second] = [randomUUID(), randomUUID(), randomUUID()];
    const putField = (multiple: boolean) =>
      configure(browser, [
        {
          operation: "putField",
          field: {
            id: fieldId,
            typeId: id("deal"),
            label: "Checks",
            valueType: "select",
            behavior: { kind: "input" },
            required: false,
            multiple,
            options: [
              { id: first, label: "Contract", color: "success", attributes: [] },
              { id: second, label: "Credit", color: "success", attributes: [] },
            ],
            position: 21,
          },
        },
      ]);
    const protect = (optionId: string) =>
      inBrowser(browser, () =>
        di.getAddRecordConfirmationRuleInteractor().invoke({ typeId: id("deal"), fieldId, optionId }),
      );
    await putField(false);
    const rule = await protect(first);
    if (!rule.ok) throw new Error(JSON.stringify(rule));

    await putField(true);

    expect(await protect(second)).toMatchObject(refusedWith("recordConfirmationChoiceNotFound"));
    await confirm(browser, passkey);
    expect(
      await inBrowser(browser, () => di.getRemoveRecordConfirmationRuleInteractor().invoke({ id: rule.data.id })),
    ).toMatchObject({ ok: true });
  });

  const approvalField = (fieldId: string, optionId: string) => ({
    operation: "putField" as const,
    field: {
      id: fieldId,
      typeId: id("deal"),
      label: `Approval ${fieldId}`,
      valueType: "select" as const,
      behavior: { kind: "input" as const, defaultValue: { kind: "select" as const, value: optionId } },
      required: false,
      multiple: false,
      options: [{ id: optionId, label: "Approved", color: "success" as const, attributes: [] }],
      position: 20,
    },
  });

  it("creates neither the meeting nor its follow-up record in the app before the confirmation, and each once after it", async () => {
    const { scheduleMeetingAction } = await import(
      "@/app/[locale]/(protected)/w/[workspace]/calendar/schedule-actions"
    );
    const { CalendarEventWriter } = await import("@/ee/calendar/calendar-event-writer");
    const { PrismaCalendarEventLinkRepo } = await import("@/ee/calendar/prisma-calendar-event-link.repository");
    const { PrismaCalendarWriteAccessRepo } = await import("@/ee/calendar/prisma-calendar-write-access.repository");
    const { EntitlementService } = await import("@/ee/subscription/entitlement.service");
    const { browser, passkey } = await protectedBrowser();
    const [fieldId, optionId, dateFieldId, calendarId, eventId] = Array.from({ length: 5 }, () => randomUUID());
    await configure(browser, [
      approvalField(fieldId, optionId),
      {
        operation: "putField",
        field: {
          id: dateFieldId,
          typeId: id("deal"),
          label: "Follow up on",
          valueType: "date",
          behavior: { kind: "input" },
          required: false,
          multiple: false,
          options: [],
          position: 22,
        },
      },
    ]);
    expect(
      await inBrowser(browser, () =>
        di.getAddRecordConfirmationRuleInteractor().invoke({ typeId: id("deal"), fieldId, optionId }),
      ),
    ).toMatchObject({ ok: true });

    const startsAt = new Date("2027-01-12T09:00:00.000Z");
    const createEvent = vi.spyOn(CalendarEventWriter.prototype, "create");
    const spies = [
      createEvent,
      vi.spyOn(EntitlementService.prototype, "require").mockResolvedValue(null),
      vi.spyOn(PrismaCalendarEventLinkRepo.prototype, "linkRecords").mockResolvedValue(undefined),
      vi.spyOn(PrismaCalendarWriteAccessRepo.prototype, "listOwnCalendars").mockResolvedValue({
        calendars: [
          {
            id: calendarId,
            name: "Work",
            unipileCalendarId: "calendar",
            timezone: null,
            provider: "google",
            connectedAccountId: randomUUID(),
            unipileAccountId: "account",
            accountStatus: "ok",
            accountLabel: null,
          },
        ],
        accountsNeedingReconnect: 0,
      }),
    ];
    createEvent.mockResolvedValue({
      ok: true,
      eventId,
      event: {
        unipileEventId: "event",
        title: "Renewal",
        description: null,
        location: null,
        conferenceUrl: null,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * MINUTE_MS),
        allDay: false,
        timezone: "Europe/Berlin",
        recurrenceRule: null,
        status: "confirmed",
        visibility: null,
        transparency: null,
        attendees: [],
        organizer: null,
      },
    });
    const deals = async () =>
      (
        await client.query('SELECT 1 FROM "CrmRecord" WHERE "companyId" = $1 AND "typeId" = $2', [
          tenant.companyId,
          id("deal"),
        ])
      ).rowCount ?? 0;
    const before = await deals();
    const schedule = () =>
      inBrowser(browser, () =>
        scheduleMeetingAction({
          title: "Renewal",
          startsAt: startsAt.toISOString(),
          durationMinutes: 30,
          timeZone: "Europe/Berlin",
          attendees: [],
          followUp: { typeId: id("deal"), dateFieldId },
        }),
      );

    try {
      expect(await schedule()).toMatchObject({ ok: false, code: "recordConfirmationRequired" });
      await confirm(browser, passkey);
      await client.query('UPDATE "PasskeySession" SET "confirmedAt" = $1 WHERE "sessionId" = $2', [
        new Date(Date.now() - 14.5 * MINUTE_MS),
        browser.sessionId,
      ]);
      expect(await schedule()).toMatchObject({ ok: false, code: "recordConfirmationRequired" });
      expect(createEvent).not.toHaveBeenCalled();
      expect(await deals()).toBe(before);

      await confirm(browser, passkey);
      expect(await schedule()).toMatchObject({
        ok: true,
        data: { id: eventId, followUp: { typeId: id("deal") }, warnings: [] },
      });
      expect(createEvent).toHaveBeenCalledOnce();
      expect(await deals()).toBe(before + 1);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("keeps a protected choice selectable in its field until the protection is removed", async () => {
    const { browser, passkey } = await protectedBrowser();
    const [fieldId, optionId] = [randomUUID(), randomUUID()];
    const { operation, field } = approvalField(fieldId, optionId);
    const [option] = field.options;
    const choice = { ...field, behavior: { kind: "input" as const } };
    await configure(browser, [{ operation, field: choice }]);
    const rule = await inBrowser(browser, () =>
      di.getAddRecordConfirmationRuleInteractor().invoke({ typeId: id("deal"), fieldId, optionId }),
    );
    if (!rule.ok) throw new Error(JSON.stringify(rule));
    const change = (changed: object) => ({
      operations: [{ operation, field: { ...choice, ...changed } }],
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    const asText = { valueType: "text" as const, options: [] };
    const withoutIt = { options: [{ ...option, id: randomUUID() }] };

    for (const changed of [asText, withoutIt]) {
      expect(
        await inBrowser(browser, () => di.getPreviewRecordConfigurationInteractor().invoke(change(changed))),
      ).toMatchObject(refusedWith("recordConfirmationProtectsChoice"));
      expect(
        await inBrowser(browser, () => di.getApplyRecordConfigurationInteractor().invoke(change(changed))),
      ).toMatchObject(refusedWith("recordConfirmationProtectsChoice"));
    }

    await confirm(browser, passkey);
    expect(await removeRule(browser, rule.data.id)).toMatchObject({ ok: true });
    await configure(browser, [{ operation, field: { ...choice, ...asText } }]);
  });

  it("keeps the name of a protected choice, and gives it to no other choice of the field", async () => {
    const { browser, passkey } = await protectedBrowser();
    const [fieldId, optionId, otherId] = [randomUUID(), randomUUID(), randomUUID()];
    const { operation, field } = approvalField(fieldId, optionId);
    const [option] = field.options;
    const other = { ...option, id: otherId, label: "Draft" };
    const named = (label: string, otherLabel: string) => ({
      operation,
      field: {
        ...field,
        options: [
          { ...option, label },
          { ...other, label: otherLabel },
        ],
      },
    });
    const change = (label: string, otherLabel: string) => ({
      operations: [named(label, otherLabel)],
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    const preview = (label: string, otherLabel: string) =>
      inBrowser(browser, () => di.getPreviewRecordConfigurationInteractor().invoke(change(label, otherLabel)));
    const apply = (label: string, otherLabel: string) =>
      inBrowser(browser, () => di.getApplyRecordConfigurationInteractor().invoke(change(label, otherLabel)));
    await configure(browser, [named("Approved", "Draft")]);
    const rule = await inBrowser(browser, () =>
      di.getAddRecordConfirmationRuleInteractor().invoke({ typeId: id("deal"), fieldId, optionId }),
    );
    if (!rule.ok) throw new Error(JSON.stringify(rule));

    for (const [label, otherLabel] of [
      ["Approved to send", "Draft"],
      ["approved", "Draft"],
      ["Draft", "Approved"],
    ]) {
      expect(await preview(label, otherLabel)).toMatchObject(refusedWith("recordConfirmationProtectsChoice"));
      expect(await apply(label, otherLabel)).toMatchObject(refusedWith("recordConfirmationProtectsChoice"));
    }
    for (const taken of ["Approved", "APPROVED", " approved "]) {
      expect(await preview("Approved", taken)).toMatchObject({
        ok: true,
        data: { valid: false, issues: [{ code: "duplicate_option_label" }] },
      });
      expect(await apply("Approved", taken)).toMatchObject({ ok: false });
    }
    await configure(browser, [named("Approved", "In review")]);

    await confirm(browser, passkey);
    expect(await removeRule(browser, rule.data.id)).toMatchObject({ ok: true });
    await configure(browser, [named("Approved to send", "Approved")]);
  });

  async function trashItemIds(batchId: string | undefined): Promise<string[]> {
    const { rows } = await client.query<{ id: string }>('SELECT "id" FROM "TrashItem" WHERE "batchId" = $1', [batchId]);
    return rows.map((item) => item.id);
  }

  async function restore(browser: Browser, batchId: string | undefined) {
    const restored = await inBrowser(browser, () => di.getRestoreTrashInteractor().invoke({ batchId: batchId ?? "" }));
    expect(restored).toMatchObject({ ok: true, data: { status: "completed", blocked: [] } });
    revision = await readRevision(browser);
  }

  async function expectKeptInTrash(browser: Browser, batchId: string | undefined, fieldId: string) {
    const itemIds = await trashItemIds(batchId);
    expect(itemIds).toHaveLength(1);

    expect(await inBrowser(browser, () => di.getPreviewTrashDeletionInteractor().invoke({ itemIds }))).toMatchObject(
      refusedWith("recordConfirmationProtectsTrash"),
    );

    const emptied = await inBrowser(browser, async () => {
      const preview = await di.getPreviewTrashDeletionInteractor().invoke({ all: true });
      if (!preview.ok) throw new Error(JSON.stringify(preview));
      return di.getEmptyTrashInteractor().invoke({ expectedImpactHash: preview.data.impactHash });
    });
    expect(emptied).toMatchObject({ ok: true, data: { failedItemIds: itemIds } });

    const purged = await di.getPurgeCompanyTrashInteractor().invoke({
      companyId: tenant.companyId,
      now: new Date(Date.now() + (TRASH_RETENTION_DAYS + 1) * DAY_MS).toISOString(),
      after: null,
    });
    expect(purged).toMatchObject({ deleted: 0, failed: 1 });

    expect(await trashItemIds(batchId)).toEqual(itemIds);
    const { rowCount } = await client.query('SELECT 1 FROM "RecordConfirmationRule" WHERE "fieldId" = $1', [fieldId]);
    expect(rowCount).toBe(1);
    revision = await readRevision(browser);
  }

  async function deleteItemsForGood(browser: Browser, itemIds: string[]) {
    const deleted = await inBrowser(browser, async () => {
      const preview = await di.getPreviewTrashDeletionInteractor().invoke({ itemIds });
      if (!preview.ok) throw new Error(JSON.stringify(preview));
      return di.getDeleteTrashPermanentlyInteractor().invoke({ itemIds, expectedImpactHash: preview.data.impactHash });
    });
    expect(deleted).toMatchObject({ ok: true, data: { deletedItemIds: itemIds } });
    revision = await readRevision(browser);
  }

  it("keeps a field with a protected choice in the trash, and creates it again only after the protection was removed", async () => {
    const { browser, passkey } = await protectedBrowser();
    const [fieldId, optionId] = [randomUUID(), randomUUID()];
    const field = approvalField(fieldId, optionId);
    await configure(browser, [field]);
    const rule = await inBrowser(browser, () =>
      di.getAddRecordConfirmationRuleInteractor().invoke({ typeId: id("deal"), fieldId, optionId }),
    );
    if (!rule.ok) throw new Error(JSON.stringify(rule));
    const { trashBatchId } = await configure(browser, [
      { operation: "delete", target: { kind: "field", id: fieldId } },
    ]);
    const otherId = randomUUID();
    await configure(browser, [approvalField(otherId, randomUUID())]);
    const other = await configure(browser, [{ operation: "delete", target: { kind: "field", id: otherId } }]);
    const bothItems = [...(await trashItemIds(other.trashBatchId)), ...(await trashItemIds(trashBatchId))];
    expect(
      await inBrowser(browser, () => di.getPreviewTrashDeletionInteractor().invoke({ itemIds: bothItems })),
    ).toMatchObject(refusedWith("recordConfirmationProtectsTrash"));

    await expectKeptInTrash(browser, trashBatchId, fieldId);
    await configure(browser, [field]);
    expect(await trashItemIds(trashBatchId)).toHaveLength(1);

    expect(await protectedValues(browser)).toContain(rule.data.id);
    expect(await removeRule(browser, rule.data.id)).toMatchObject(refusedWith("recordConfirmationRequired"));
    await confirm(browser, passkey);
    expect(await removeRule(browser, rule.data.id)).toMatchObject({ ok: true });
    await deleteItemsForGood(browser, await trashItemIds(trashBatchId));
    await configure(browser, [field]);
    expect(await protectedValues(browser)).not.toContain(rule.data.id);
    const secondBrowser = await signIn(owner);
    expect(await inBrowser(secondBrowser, () => mutateRecordAction(createDeal()))).toMatchObject({ ok: true });
  });

  it("keeps a list with a protected choice in the trash until the protection is removed", async () => {
    const { browser, passkey } = await protectedBrowser();
    const [typeId, fieldId, optionId] = [randomUUID(), randomUUID(), randomUUID()];
    const { operation, field } = approvalField(fieldId, optionId);
    await configure(browser, [
      {
        operation: "createType",
        reference: typeId,
        label: "Contract",
        pluralLabel: "Contracts",
        description: "",
        icon: "list",
        embedded: false,
        accessPresetId: null,
      },
      { operation, field: { ...field, typeId } },
    ]);
    const rule = await inBrowser(browser, () =>
      di.getAddRecordConfirmationRuleInteractor().invoke({ typeId, fieldId, optionId }),
    );
    if (!rule.ok) throw new Error(JSON.stringify(rule));
    const deleteList = { operation: "delete" as const, target: { kind: "type" as const, id: typeId } };
    const { trashBatchId } = await configure(browser, [deleteList]);

    await expectKeptInTrash(browser, trashBatchId, fieldId);

    await restore(browser, trashBatchId);
    await confirm(browser, passkey);
    expect(await removeRule(browser, rule.data.id)).toMatchObject({ ok: true });
    const again = await configure(browser, [deleteList]);
    await deleteItemsForGood(browser, await trashItemIds(again.trashBatchId));
  });

  it("does not ask for a new record while the protected field, whose value it would start with, is in the trash", async () => {
    const { browser } = await protectedBrowser();
    const fieldId = randomUUID();
    const optionId = randomUUID();
    await configure(browser, [approvalField(fieldId, optionId)]);
    expect(await inBrowser(browser, () => mutateRecordAction(createDeal()))).toMatchObject({ ok: true });

    const rule = { typeId: id("deal"), fieldId, optionId };
    expect(await inBrowser(browser, () => di.getAddRecordConfirmationRuleInteractor().invoke(rule))).toMatchObject({
      ok: true,
    });
    expect(await inBrowser(browser, () => mutateRecordAction(createDeal()))).toMatchObject(asksForPasskey);

    const { trashBatchId } = await configure(browser, [
      { operation: "delete", target: { kind: "field", id: fieldId } },
    ]);
    expect(await inBrowser(browser, () => mutateRecordAction(createDeal()))).toMatchObject({ ok: true });

    await restore(browser, trashBatchId);
    expect(await inBrowser(browser, () => mutateRecordAction(createDeal()))).toMatchObject(asksForPasskey);
  });

  it("counts a confirmation for 15 minutes and only in the browser that made it", async () => {
    const { browser, passkey } = await protectedBrowser();
    const secondBrowser = await signIn(owner);
    const recordId = await newDeal(browser);
    await confirm(browser, passkey);

    expect(await inBrowser(secondBrowser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject(
      asksForPasskey,
    );

    const confirmedBefore = (ms: number) =>
      client.query('UPDATE "PasskeySession" SET "confirmedAt" = $1 WHERE "sessionId" = $2', [
        new Date(Date.now() - ms),
        browser.sessionId,
      ]);
    await confirmedBefore(EXPIRED_MS);
    expect(await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject(
      asksForPasskey,
    );
    await confirmedBefore(14.5 * MINUTE_MS);
    expect(await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject({
      ok: true,
    });
  });

  it("never marks a change over the API, even next to a confirmed browser session", async () => {
    const { browser, passkey } = await protectedBrowser();
    const recordId = await newDeal(browser);
    await confirm(browser, passkey);

    const forged = await mutateOverRest(
      rest(
        "records/mutate",
        { "x-api-key": owner.apiKey },
        {
          ...moveDeal(recordId, 1, "won"),
          confirmation: { at: new Date().toISOString(), userId: owner.user.id, passkeyId: randomUUID() },
        },
      ),
    );
    expect(forged.status).toBe(400);

    const response = await mutateOverRest(
      rest("records/mutate", { "x-api-key": owner.apiKey, cookie: browser.cookie }, moveDeal(recordId, 1, "won")),
    );
    expect(response.status).toBe(200);
    const [updated] = await history(recordId);
    expect(updated).toMatchObject({ event: "record.updated", actor: { via: { kind: "apiKey" } } });
    expect(updated.changes.confirmation).toBeUndefined();
  });

  it("accepts each answer once, only for its own challenge, and only from a passkey of the person", async () => {
    const { browser, passkey } = await protectedBrowser();
    const finish = (target: Browser, response: ReturnType<SoftwarePasskey["confirm"]>) =>
      inBrowser(target, () => di.getFinishPasskeyConfirmationInteractor().invoke({ response }));
    const refused = refusedWith("passkeyNotAccepted");

    const accepted = passkey.confirm(await confirmationOptions(browser));
    expect(await finish(browser, accepted)).toEqual({ ok: true, data: true });
    expect(await finish(browser, accepted)).toMatchObject(refused);

    await confirmationOptions(browser);
    expect(await finish(browser, accepted)).toMatchObject(refused);

    const otherBrowser = await signIn(owner);
    const forOtherBrowser = passkey.confirm(await confirmationOptions(otherBrowser));
    expect(await finish(browser, forOtherBrowser)).toMatchObject(refused);

    const colleagueBrowser = await signIn(colleague);
    const foreign = createSoftwarePasskey({ origin: ORIGIN });
    await addPasskey(colleagueBrowser, foreign);
    expect(await finish(browser, foreign.confirm(await confirmationOptions(browser)))).toMatchObject(refused);

    const late = passkey.confirm(await confirmationOptions(browser));
    await client.query('UPDATE "PasskeySession" SET "challengeExpiresAt" = $1 WHERE "sessionId" = $2', [
      new Date(Date.now() - 1),
      browser.sessionId,
    ]);
    expect(await finish(browser, late)).toMatchObject(refused);
  });

  it("uses up the question with a wrong answer too", async () => {
    const { browser, passkey } = await protectedBrowser();
    const earlier = passkey.confirm(await confirmationOptions(browser));
    const right = passkey.confirm(await confirmationOptions(browser));
    const finish = (response: ReturnType<SoftwarePasskey["confirm"]>) =>
      inBrowser(browser, () => di.getFinishPasskeyConfirmationInteractor().invoke({ response }));

    expect(await finish(earlier)).toMatchObject(refusedWith("passkeyNotAccepted"));
    expect(await finish(right)).toMatchObject(refusedWith("passkeyNotAccepted"));
  });

  it("asks only for a change the person may make", async () => {
    const { browser } = await protectedBrowser();
    const recordId = await newDeal(browser);
    const refusal = async (change: ReturnType<typeof moveDeal>) => {
      const result = await inBrowser(browser, () => mutateRecordAction(change));
      return result.ok ? null : result.failure?.issues[0].customCode;
    };

    expect(await refusal(moveDeal(randomUUID(), 1, "won"))).toBe("recordNotFound");
    expect(await refusal(moveDeal(recordId, 7, "won"))).toBe("recordVersionChanged");
    expect(await refusal(moveDeal(recordId, 1, "won"))).toBe("recordConfirmationRequired");
  });

  it("does not accept a registration as a confirmation, nor a device that did not check the person", async () => {
    const browser = await signIn(owner);
    const unchecked = createSoftwarePasskey({ origin: ORIGIN, userVerified: false });
    expect(await addPasskey(browser, unchecked)).toMatchObject(refusedWith("passkeyNotAccepted"));
    const elsewhere = createSoftwarePasskey({ origin: "http://localhost:4999" });
    expect(await addPasskey(browser, elsewhere)).toMatchObject(refusedWith("passkeyWrongAddress"));

    const passkey = createSoftwarePasskey({ origin: ORIGIN });
    await addPasskey(browser, passkey);
    const register = (name: string) =>
      inBrowser(browser, () => di.getStartPasskeyRegistrationInteractor().invoke({ name }));
    const blankName = { issues: [{ code: "too_small", path: ["name"] }] };
    expect(await register(" ")).toMatchObject({ ok: false, error: blankName });
    const registration = await register("Tablet");
    if (!registration.ok) throw new Error(JSON.stringify(registration));
    const { challenge } = registration.data;
    expect(
      await inBrowser(browser, () =>
        di.getFinishPasskeyConfirmationInteractor().invoke({ response: passkey.confirm({ challenge }) }),
      ),
    ).toMatchObject(refusedWith("passkeyNotAccepted"));
  });

  it("refuses a confirmation from another address, without a check of the person, and from a copied device", async () => {
    const { browser, passkey } = await protectedBrowser();
    const { device } = passkey;
    expect(await confirm(browser, passkey)).toEqual({ ok: true, data: true });

    device.origin = "http://localhost:4999";
    expect(await confirm(browser, passkey)).toMatchObject(refusedWith("passkeyWrongAddress"));
    device.origin = ORIGIN;

    device.userVerified = false;
    expect(await confirm(browser, passkey)).toMatchObject(refusedWith("passkeyNotAccepted"));
    device.userVerified = true;

    device.counter = 0;
    expect(await confirm(browser, passkey)).toMatchObject(refusedWith("passkeyNotAccepted"));

    device.counter = 10;
    expect(await confirm(browser, passkey)).toEqual({ ok: true, data: true });
  });

  it("adds and removes a passkey only shortly after a sign-in", async () => {
    const { passkeyId } = await protectedBrowser();
    const oldBrowser = await signIn(owner, new Date(Date.now() - EXPIRED_MS));
    const refused = refusedWith("passkeyFreshSignInRequired");

    expect(await addPasskey(oldBrowser, createSoftwarePasskey({ origin: ORIGIN }))).toMatchObject(refused);
    expect(await inBrowser(oldBrowser, () => di.getRemovePasskeyInteractor().invoke({ id: passkeyId }))).toMatchObject(
      refused,
    );
    expect(await inBrowser(oldBrowser, () => di.getGetPasskeysInteractor().invoke())).toMatchObject({
      ok: true,
      data: { freshSignIn: false, passkeys: [{ name: "Phone" }, { name: "Laptop" }] },
    });

    const colleagueBrowser = await signIn(colleague);
    expect(
      await inBrowser(colleagueBrowser, () => di.getRemovePasskeyInteractor().invoke({ id: passkeyId })),
    ).toMatchObject(refusedWith("passkeyNotFound"));
  });

  it("keeps the higher count when an earlier confirmation arrives late, and takes a device that never counts", async () => {
    const { browser, passkeyId } = await protectedBrowser();
    const save = (counter: number) =>
      inBrowser(browser, () =>
        di
          .getPasskeyRepo()
          .saveConfirmation(
            { authUserId: owner.authUserId, sessionId: browser.sessionId },
            { passkeyId, confirmedAt: new Date() },
            counter,
          ),
      );
    const stored = async () => {
      const { rows } = await client.query<{ counter: string; lastUsedAt: Date | null }>(
        'SELECT "counter", "lastUsedAt" FROM "Passkey" WHERE "id" = $1',
        [passkeyId],
      );
      return rows[0];
    };

    await save(0);
    expect((await stored()).lastUsedAt).not.toBeNull();
    await save(7);
    await save(6);
    expect((await stored()).counter).toBe("7");
  });

  it("keeps the limit when two browsers have both begun to add the last passkey", async () => {
    await client.query(
      `INSERT INTO "Passkey" ("id", "authUserId", "credentialId", "publicKey", "name")
       SELECT gen_random_uuid(), $1, gen_random_uuid(), '\\x00', 'Key' FROM generate_series(1, 19)`,
      [owner.authUserId],
    );
    const browsers = [await signIn(owner), await signIn(owner)];
    const started: { browser: Browser; response: ReturnType<SoftwarePasskey["register"]> }[] = [];
    for (const browser of browsers) {
      const options = await inBrowser(browser, () =>
        di.getStartPasskeyRegistrationInteractor().invoke({ name: "Phone" }),
      );
      if (!options.ok) throw new Error(JSON.stringify(options));
      started.push({ browser, response: createSoftwarePasskey({ origin: ORIGIN }).register(options.data) });
    }
    const finish = ({ browser, response }: (typeof started)[number]) =>
      inBrowser(browser, () => di.getFinishPasskeyRegistrationInteractor().invoke({ name: "Phone", response }));

    expect(await finish(started[0])).toMatchObject({ ok: true });
    expect(await finish(started[1])).toMatchObject(refusedWith("passkeyLimitReached"));
  });

  async function addPasskeyWhile(browser: Browser, passkey: SoftwarePasskey, meanwhile: () => Promise<unknown>) {
    const { PasskeyCeremonyService } = await import("@/features/passkey/passkey-ceremony.service");
    const checking = vi
      .spyOn(PasskeyCeremonyService.prototype, "registered")
      .mockImplementationOnce(async (...answer) => {
        await meanwhile();
        return new PasskeyCeremonyService(ORIGIN).registered(...answer);
      });

    try {
      const added = await addPasskey(browser, passkey);
      expect(checking).toHaveBeenCalledTimes(2);
      return added;
    } finally {
      checking.mockRestore();
    }
  }

  it("leaves a question of another tab open while a passkey is added", async () => {
    const { browser, passkey } = await protectedBrowser();
    let question: Awaited<ReturnType<typeof confirmationOptions>> | undefined;

    const added = await addPasskeyWhile(browser, createSoftwarePasskey({ origin: ORIGIN }), async () => {
      question = await confirmationOptions(browser);
    });
    expect(added).toMatchObject({ ok: true });

    if (!question) throw new Error("The other tab was not asked");
    const response = passkey.confirm(question);
    const answer = () => inBrowser(browser, () => di.getFinishPasskeyConfirmationInteractor().invoke({ response }));
    expect(await answer()).toEqual({ ok: true, data: true });
    expect(await answer()).toMatchObject(refusedWith("passkeyNotAccepted"));
  });

  it("saves a passkey only while the session that adds it exists", async () => {
    const browser = await signIn(owner);

    const added = await addPasskeyWhile(browser, createSoftwarePasskey({ origin: ORIGIN }), () =>
      client.query('DELETE FROM "AuthSession" WHERE "id" = $1', [browser.sessionId]),
    );
    expect(added).toMatchObject(refusedWith("permissionDenied"));

    const { rowCount } = await client.query('SELECT 1 FROM "Passkey" WHERE "authUserId" = $1', [owner.authUserId]);
    expect(rowCount).toBe(0);
  });

  it("accepts a confirmation only while the session that gives it exists", async () => {
    const { PasskeyCeremonyService } = await import("@/features/passkey/passkey-ceremony.service");
    const { browser, passkey, passkeyId } = await protectedBrowser();
    const checking = vi.spyOn(PasskeyCeremonyService.prototype, "confirmedCounter").mockImplementationOnce(async () => {
      await client.query('DELETE FROM "AuthSession" WHERE "id" = $1', [browser.sessionId]);
      return 1;
    });

    try {
      expect(await confirm(browser, passkey)).toMatchObject(refusedWith("permissionDenied"));
      expect(checking).toHaveBeenCalledOnce();
    } finally {
      checking.mockRestore();
    }
    const { rows } = await client.query('SELECT "lastUsedAt" FROM "Passkey" WHERE "id" = $1', [passkeyId]);
    expect(rows).toEqual([{ lastUsedAt: null }]);
  });

  it("forgets a confirmation when its passkey is removed", async () => {
    const { browser, passkey, passkeyId } = await protectedBrowser();
    const recordId = await newDeal(browser);
    await confirm(browser, passkey);

    expect(await inBrowser(browser, () => di.getRemovePasskeyInteractor().invoke({ id: passkeyId }))).toEqual({
      ok: true,
      data: passkeyId,
    });
    expect(await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject(
      asksForPasskey,
    );
  });

  const removeRule = (browser: Browser, ruleId: string) =>
    inBrowser(browser, () => di.getRemoveRecordConfirmationRuleInteractor().invoke({ id: ruleId }));

  async function protectedValues(browser: Browser): Promise<string[]> {
    const settings = await inBrowser(browser, () => di.getGetRecordConfirmationSettingsInteractor().invoke());
    if (!settings.ok) throw new Error(JSON.stringify(settings));
    return settings.data.rules.map((rule) => rule.id);
  }

  it("removes a protected value only after a confirmation in the same browser from the last 15 minutes", async () => {
    const { browser, passkey, ruleId } = await protectedBrowser();
    const secondBrowser = await signIn(owner);
    const refused = refusedWith("recordConfirmationRequired");

    expect(await removeRule(browser, ruleId)).toMatchObject(refused);
    expect(await removeRule(browser, randomUUID())).toMatchObject(refusedWith("recordConfirmationChoiceNotFound"));

    await confirm(browser, passkey);
    expect(await removeRule(secondBrowser, ruleId)).toMatchObject(refused);
    await client.query('UPDATE "PasskeySession" SET "confirmedAt" = $1 WHERE "sessionId" = $2', [
      new Date(Date.now() - EXPIRED_MS),
      browser.sessionId,
    ]);
    expect(await removeRule(browser, ruleId)).toMatchObject(refused);
    expect(await protectedValues(browser)).toEqual([ruleId]);

    await confirm(browser, passkey);
    expect(await removeRule(browser, ruleId)).toEqual({ ok: true, data: ruleId });
    expect(await protectedValues(browser)).toEqual([]);
  });

  it("keeps the protection when every passkey is gone, and takes one new passkey to remove it", async () => {
    const { browser, passkey, ruleId } = await protectedBrowser();
    await confirm(browser, passkey);
    const passkeys = await inBrowser(browser, () => di.getGetPasskeysInteractor().invoke());
    if (!passkeys.ok) throw new Error(JSON.stringify(passkeys));
    for (const { id: passkeyId } of passkeys.data.passkeys)
      await inBrowser(browser, () => di.getRemovePasskeyInteractor().invoke({ id: passkeyId }));

    expect(await removeRule(browser, ruleId)).toMatchObject(refusedWith("recordConfirmationRequired"));
    expect(await inBrowser(browser, () => di.getStartPasskeyConfirmationInteractor().invoke())).toEqual({
      ok: true,
      data: null,
    });

    const oldBrowser = await signIn(owner, new Date(Date.now() - EXPIRED_MS));
    const added = createSoftwarePasskey({ origin: ORIGIN });
    expect(await addPasskey(oldBrowser, added)).toMatchObject(refusedWith("passkeyFreshSignInRequired"));

    const newBrowser = await signIn(owner);
    expect(await addPasskey(newBrowser, added)).toMatchObject({ ok: true });
    expect(await removeRule(newBrowser, ruleId)).toMatchObject(refusedWith("recordConfirmationRequired"));
    await confirm(newBrowser, added);
    expect(await removeRule(newBrowser, ruleId)).toEqual({ ok: true, data: ruleId });
  });

  it("lets a colleague who may manage the workspace remove it with a passkey of their own", async () => {
    const { ruleId } = await protectedBrowser();
    const colleagueBrowser = await signIn(colleague);
    expect(await removeRule(colleagueBrowser, ruleId)).toMatchObject(refusedWith("recordConfirmationRequired"));

    const passkey = createSoftwarePasskey({ origin: ORIGIN });
    await addPasskey(colleagueBrowser, passkey);
    await confirm(colleagueBrowser, passkey);
    expect(await removeRule(colleagueBrowser, ruleId)).toEqual({ ok: true, data: ruleId });
  });

  it("protects a value only for a person with two passkeys, once per value, and stops when the rule is removed", async () => {
    const browser = await signIn(owner);
    const passkey = createSoftwarePasskey({ origin: ORIGIN });
    const addRule = () => inBrowser(browser, () => di.getAddRecordConfirmationRuleInteractor().invoke(wonDeals()));
    const twoPasskeys = refusedWith("recordConfirmationTwoPasskeys");

    expect(await addRule()).toMatchObject(twoPasskeys);
    await addPasskey(browser, passkey);
    expect(await addRule()).toMatchObject(twoPasskeys);
    await addPasskey(browser, createSoftwarePasskey({ origin: ORIGIN }), "Laptop");
    const rule = await addRule();
    if (!rule.ok) throw new Error(JSON.stringify(rule));
    expect(await addRule()).toMatchObject(refusedWith("recordConfirmationExists"));

    const recordId = await newDeal(browser);
    expect(await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject(
      asksForPasskey,
    );
    await confirm(browser, passkey);
    expect(await removeRule(browser, rule.data.id)).toMatchObject({ ok: true });
    await client.query('UPDATE "PasskeySession" SET "confirmedAt" = NULL, "passkeyId" = NULL WHERE "sessionId" = $1', [
      browser.sessionId,
    ]);
    expect(await inBrowser(browser, () => mutateRecordAction(moveDeal(recordId, 1, "won")))).toMatchObject({
      ok: true,
    });
  });
});
