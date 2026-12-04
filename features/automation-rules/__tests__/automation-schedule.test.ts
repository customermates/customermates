import { beforeEach, describe, expect, it, vi } from "vitest";

import { createMockUser } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  MOCK_PRISMA_DB_MODULE,
  MOCK_ZOD_MODULE,
  createMockDiModule,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser({
  id: "00000000-0000-4000-8000-000000000010",
  companyId: "00000000-0000-4000-8000-000000000011",
});

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: (namespace?: string) => {
    const t = (key: string) => (namespace ? `${namespace}.${key}` : key);
    return Promise.resolve(Object.assign(t, { raw: t }));
  },
  getLocale: () => Promise.resolve("en"),
}));

import { runWithTenant } from "@/core/decorators/tenant-context";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { AutomationRunTriggerSource } from "@/features/agent-jobs/agent-job-trigger-source";

import { AutomationEffectRunner } from "../automation-effect-runner";
import { ScheduleTriggerSchema, UpsertAutomationRuleSchema } from "../automation-rule.schema";
import { nextScheduleFireAt, scheduleOccurrenceKey } from "../automation-schedule";
import { DiscardAutomationRuleRunInteractor } from "../discard-automation-rule-run.interactor";
import { RunAutomationRuleInteractor } from "../run-automation-rule.interactor";
import { SetAutomationRuleEnabledInteractor } from "../set-automation-rule-enabled.interactor";
import { SweepAutomationRulesInteractor } from "../sweep-automation-rules.interactor";
import { UpsertAutomationRuleInteractor } from "../upsert-automation-rule.interactor";
import { FakeAutomationRuleRepo } from "./fake-automation-rule-repo";
import { FakeDateCandidateReader } from "./fake-date-candidate-reader";

const COMPANY = "00000000-0000-4000-8000-000000000011";
const OWNER = "00000000-0000-4000-8000-000000000010";
const RULE = "00000000-0000-4000-8000-0000000000a1";
const DEALS = "11111111-1111-4111-8111-111111111111";
const STAGE = "22222222-2222-4222-8222-222222222222";
const RUNNER = "00000000-0000-4000-8000-0000000000c1";
const NOW = new Date("2026-12-04T08:02:00.000Z");
const WEEKDAYS = { kind: "schedule", cronExpression: "0 9 * * 1-5", timezone: "Europe/Berlin" } as const;
const notify = { kind: "notify", recipients: { ruleOwner: true }, title: "Weekly look at {{rule.name}}" };
const onRunner = { kind: "agent", runtime: "runner", prompt: "Review the open deals", runnerId: RUNNER };

const MODEL = {
  revision: 1,
  types: [{ id: DEALS, label: "Deal", archived: false, primaryFieldId: null }],
  fields: [
    {
      id: STAGE,
      typeId: DEALS,
      label: "Stage",
      valueType: "select",
      behavior: { kind: "input" },
      archived: false,
      required: false,
      options: [{ id: "won", label: "won" }],
    },
  ],
  relationships: [],
};

function recordsPort() {
  return { model: vi.fn().mockResolvedValue(MODEL), read: vi.fn().mockResolvedValue(null), mutate: vi.fn() };
}

function unlimited() {
  return { activeRuleAllowance: vi.fn().mockResolvedValue({ limit: null, price: "" }) };
}

function errorOf(result: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; params?: unknown }> } }) {
  const issue = result.error?.issues[0];
  return { path: issue?.path, error: (issue?.params as { error?: string } | undefined)?.error };
}

describe("the schedule trigger", () => {
  it("takes a five-field cron expression and a time zone, UTC when none is given", () => {
    expect(ScheduleTriggerSchema.parse(WEEKDAYS)).toEqual(WEEKDAYS);
    expect(ScheduleTriggerSchema.parse({ kind: "schedule", cronExpression: " 30 7 1 * * " })).toEqual({
      kind: "schedule",
      cronExpression: "30 7 1 * *",
      timezone: "UTC",
    });
  });

  it("refuses an unreadable expression, one that runs more often than every 15 minutes and an unknown zone", () => {
    expect(errorOf(ScheduleTriggerSchema.safeParse({ kind: "schedule", cronExpression: "every day" }))).toEqual({
      path: ["cronExpression"],
      error: CustomErrorCode.routineScheduleInvalid,
    });
    expect(errorOf(ScheduleTriggerSchema.safeParse({ kind: "schedule", cronExpression: "*/5 * * * *" }))).toEqual({
      path: ["cronExpression"],
      error: CustomErrorCode.routineScheduleTooFrequent,
    });
    expect(
      ScheduleTriggerSchema.safeParse({ kind: "schedule", cronExpression: "0 9 * * *", timezone: "Mars/Olympus" })
        .success,
    ).toBe(false);
  });

  it("has no record, so a rule on it takes no conditions or record steps but may ask an agent on a runner", () => {
    const rule = (extra: Record<string, unknown>) =>
      UpsertAutomationRuleSchema.safeParse({ name: "Weekly review", trigger: WEEKDAYS, effects: [onRunner], ...extra });

    expect(rule({}).success).toBe(true);
    expect(rule({ effects: [notify, onRunner] }).success).toBe(true);
    expect(errorOf(rule({ conditions: [{ fieldId: STAGE, operator: "notEmpty" }] })).path).toEqual(["conditions"]);
    const setStage = { kind: "setField", fields: [{ fieldId: STAGE, value: { kind: "select", value: "won" } }] };
    expect(errorOf(rule({ effects: [setStage] })).path).toEqual(["effects"]);
  });

  it("refuses an expression that can never fire", () => {
    expect(errorOf(ScheduleTriggerSchema.safeParse({ kind: "schedule", cronExpression: "0 9 31 2 *" }))).toEqual({
      path: ["cronExpression"],
      error: CustomErrorCode.routineScheduleInvalid,
    });
  });

  it("fires once across the daylight-saving changes and skips a local time that does not exist that day", () => {
    const daily = (cronExpression: string) => ({ cronExpression, timezone: "Europe/Berlin" });
    const autumnFirst = nextScheduleFireAt(daily("30 2 * * *"), new Date("2026-10-25T00:00:00.000Z"));
    expect(autumnFirst).toEqual(new Date("2026-10-25T01:30:00.000Z"));
    expect(nextScheduleFireAt(daily("30 2 * * *"), new Date("2026-10-24T00:30:00.000Z"))).toEqual(autumnFirst);
    expect(nextScheduleFireAt(daily("30 2 * * *"), autumnFirst ?? new Date())).toEqual(
      new Date("2026-10-26T01:30:00.000Z"),
    );
    expect(nextScheduleFireAt(daily("30 2 * * *"), new Date("2026-03-28T23:00:00.000Z"))).toEqual(
      new Date("2026-03-30T00:30:00.000Z"),
    );
    expect(nextScheduleFireAt(daily("0 9 * * *"), new Date("2026-03-29T06:00:00.000Z"))).toEqual(
      new Date("2026-03-29T07:00:00.000Z"),
    );
  });

  it("finds the next time in the rule's time zone", () => {
    expect(nextScheduleFireAt(WEEKDAYS, NOW)).toEqual(new Date("2026-12-07T08:00:00.000Z"));
    expect(nextScheduleFireAt(WEEKDAYS, new Date("2026-12-04T07:00:00.000Z"))).toEqual(
      new Date("2026-12-04T08:00:00.000Z"),
    );
    expect(scheduleOccurrenceKey(new Date("2026-12-04T08:00:00.000Z"))).toBe("schedule:2026-12-04T08:00:00.000Z");
  });
});

describe("saving and switching a scheduled rule", () => {
  let repo: FakeAutomationRuleRepo;
  beforeEach(() => {
    repo = new FakeAutomationRuleRepo();
  });

  const save = (input: unknown, at = NOW) =>
    runWithTenant(mockUser, () =>
      new UpsertAutomationRuleInteractor(repo, recordsPort() as never, unlimited(), null, null, () => at).invoke(
        input as never,
      ),
    );

  it("stores when it runs next and shows it while the rule is on", async () => {
    const result = await save({ name: "Weekly review", trigger: WEEKDAYS, effects: [notify] });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.trigger).toEqual(WEEKDAYS);
    expect(result.data.nextFireAt).toBe("2026-12-07T08:00:00.000Z");
    expect(repo.rules.get(result.data.id)?.triggerKind).toBe("schedule");
  });

  it("keeps the next time when only the name changes, moves it when the schedule changes, clears it for an event", async () => {
    const created = await save({ name: "Weekly review", trigger: WEEKDAYS, effects: [notify] });
    if (!created.ok) throw new Error("expected the rule");
    const id = created.data.id;
    const later = new Date("2026-12-07T07:59:00.000Z");

    const renamed = await save({ id, name: "Monday review" }, later);
    expect(renamed.ok && renamed.data.nextFireAt).toBe("2026-12-07T08:00:00.000Z");

    const daily = await save({ id, trigger: { ...WEEKDAYS, cronExpression: "0 18 * * *" } }, later);
    expect(daily.ok && daily.data.nextFireAt).toBe("2026-12-07T17:00:00.000Z");

    const onEvent = await save({ id, trigger: { kind: "recordCreated", typeId: DEALS } }, later);
    expect(onEvent.ok && onEvent.data.nextFireAt).toBeNull();
    expect(repo.rules.get(id)?.nextFireAt).toBeNull();
  });

  it("starts from the next time again when a paused rule is switched on, never from a time that passed", async () => {
    repo.addRule({
      id: RULE,
      enabled: false,
      triggerKind: "schedule",
      trigger: WEEKDAYS,
      effects: [notify],
      nextFireAt: new Date("2026-11-20T08:00:00.000Z"),
    });
    const agentJobs = { cancelQueuedForRuleUnscoped: vi.fn().mockResolvedValue(0) };

    const result = await runWithTenant(mockUser, () =>
      new SetAutomationRuleEnabledInteractor(repo, unlimited(), agentJobs, () => NOW).invoke({
        id: RULE,
        enabled: true,
      }),
    );

    expect(result.ok && result.data.nextFireAt).toBe("2026-12-07T08:00:00.000Z");
  });
});

describe("sweeping scheduled rules", () => {
  let repo: FakeAutomationRuleRepo;
  let dispatch: ReturnType<typeof vi.fn>;
  const due = new Date("2026-12-04T08:00:00.000Z");
  const sweep = (at = NOW) =>
    new SweepAutomationRulesInteractor(
      repo,
      new FakeDateCandidateReader(repo),
      { dispatch } as never,
      new DiscardAutomationRuleRunInteractor(repo, () => at),
    ).invoke(at);
  const seed = (overrides: Record<string, unknown> = {}) =>
    repo.addRule({
      id: RULE,
      triggerKind: "schedule",
      trigger: WEEKDAYS,
      effects: [onRunner],
      nextFireAt: due,
      ...overrides,
    } as never);

  beforeEach(() => {
    repo = new FakeAutomationRuleRepo();
    dispatch = vi.fn().mockResolvedValue(undefined);
  });

  it("admits one run without a record for the time that came due, starts it and moves on to the next time", async () => {
    seed();

    expect(await sweep()).toMatchObject({ automationRulesAdmitted: 1 });
    const [run] = [...repo.runs.values()];
    expect(run).toMatchObject({
      ruleId: RULE,
      occurrenceKey: "schedule:2026-12-04T08:00:00.000Z",
      triggerKind: "schedule",
      typeId: null,
      recordId: null,
      scheduledFor: due,
      payload: { chain: [], fireAt: "2026-12-04T08:00:00.000Z" },
    });
    expect(dispatch).toHaveBeenCalledWith("run-automation-rule", {
      runId: run?.id,
      companyId: COMPANY,
      ownerUserId: OWNER,
    });
    expect(repo.rules.get(RULE)?.nextFireAt).toEqual(new Date("2026-12-07T08:00:00.000Z"));

    expect(await sweep(new Date("2026-12-04T08:07:00.000Z"))).toMatchObject({ automationRulesAdmitted: 0 });
    expect(repo.runs.size).toBe(1);
  });

  it("never admits the same time twice, even when two sweeps meet", async () => {
    seed();
    await repo.admitRunUnscoped({
      companyId: COMPANY,
      ruleId: RULE,
      occurrenceKey: scheduleOccurrenceKey(due),
      triggerKind: "schedule",
      typeId: null,
      recordId: null,
      payload: { chain: [] },
      depth: 0,
      scheduledFor: due,
    });

    expect(await sweep()).toMatchObject({ automationRulesAdmitted: 0 });
    expect(repo.runs.size).toBe(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(repo.rules.get(RULE)?.nextFireAt).toEqual(new Date("2026-12-07T08:00:00.000Z"));
  });

  it("skips a time missed by more than an hour and a rule without an owner, and leaves paused rules alone", async () => {
    seed({ nextFireAt: new Date("2026-12-04T06:59:00.000Z") });
    expect(await sweep()).toMatchObject({ automationRulesAdmitted: 0 });
    expect(repo.rules.get(RULE)?.nextFireAt).toEqual(new Date("2026-12-07T08:00:00.000Z"));

    seed({ ownerUserId: null });
    expect(await sweep()).toMatchObject({ automationRulesAdmitted: 0 });
    expect(repo.rules.get(RULE)?.nextFireAt).toEqual(new Date("2026-12-07T08:00:00.000Z"));

    seed({ enabled: false });
    await sweep();
    expect(repo.rules.get(RULE)?.nextFireAt).toEqual(due);
    expect(repo.runs.size).toBe(0);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("running a scheduled run", () => {
  it("skips a queued scheduled run once its rule starts on an event instead", async () => {
    const repo = new FakeAutomationRuleRepo();
    repo.addRule({
      id: RULE,
      triggerKind: "recordCreated",
      trigger: { kind: "recordCreated", typeId: DEALS },
      effects: [notify],
    });
    const runId = await repo.admitRunUnscoped({
      companyId: COMPANY,
      ruleId: RULE,
      occurrenceKey: "schedule:2026-12-04T08:00:00.000Z",
      triggerKind: "schedule",
      typeId: null,
      recordId: null,
      payload: { chain: [], fireAt: "2026-12-04T08:00:00.000Z" },
      depth: 0,
      scheduledFor: NOW,
    });
    const notifications = { notify: vi.fn() };
    const runner = new AutomationEffectRunner(
      recordsPort() as never,
      notifications,
      { publish: vi.fn() },
      { findOutboundWebhookUnscoped: vi.fn() },
    );

    const result = await runWithTenant(mockUser, () =>
      new RunAutomationRuleInteractor(repo, runner, recordsPort() as never, () => NOW).invoke({ runId: runId ?? "" }),
    );

    expect(result).toEqual({ ok: true, data: { status: "skipped" } });
    expect(notifications.notify).not.toHaveBeenCalled();
  });
});

describe("trust of a scheduled agent step", () => {
  it("queues the agent job as trusted: no event and no record started it", async () => {
    const agents = { enqueue: vi.fn().mockResolvedValue({ ok: true, jobId: "job-1" }) };
    const runner = new AutomationEffectRunner(
      { read: vi.fn(), model: vi.fn(), mutate: vi.fn() } as never,
      { notify: vi.fn() },
      { publish: vi.fn() },
      { findOutboundWebhookUnscoped: vi.fn() },
      agents,
    );

    await runner.run([onRunner as never], {
      companyId: COMPANY,
      runId: "00000000-0000-4000-8000-0000000000b1",
      rule: { id: RULE, name: "Weekly review", ownerUserId: OWNER, trigger: WEEKDAYS },
      recordRef: null,
      now: NOW,
      admittedAt: NOW,
    });

    expect(agents.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ runtime: "runner", runnerId: RUNNER, promptUntrusted: false, recordRef: null }),
    );
    const events = { findUnscoped: vi.fn(), findLatestRecordWritesUnscoped: vi.fn() };
    const source = new AutomationRunTriggerSource(
      {
        findRunUnscoped: vi.fn().mockResolvedValue({
          run: { typeId: null, recordId: null, payload: { chain: [], fireAt: "2026-12-04T08:00:00.000Z" } },
          rule: { trigger: WEEKDAYS },
        }),
      } as never,
      events,
      { canAccessThread: vi.fn(), listLinks: vi.fn() },
    );
    expect(await source.triggerOf({ companyId: COMPANY, runId: "run" })).toEqual({ outside: false, message: null });
    expect(events.findUnscoped).not.toHaveBeenCalled();
    expect(events.findLatestRecordWritesUnscoped).not.toHaveBeenCalled();
  });
});
