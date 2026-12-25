import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { createMockUser, createMockUserWithPermissions } from "@/tests/helpers/mock-user";
import { Action, Resource } from "@/generated/prisma";
import {
  MOCK_ENV_MODULE,
  createMockDiModule,
  MOCK_ZOD_MODULE,
  MOCK_PRISMA_DB_MODULE,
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

import { ROUTINE_TRIGGER_EVENTS, RoutineDtoSchema, RoutineRunDtoSchema, UpsertRoutineSchema } from "../routine.schema";
import { RunRoutineNowInteractor } from "../run-routine-now.interactor";
import { FailRoutineRunInteractor } from "../fail-routine-run.interactor";
import { StartRoutineRunInteractor } from "../start-routine-run.interactor";
import { SweepDueRoutinesInteractor } from "../sweep-due-routines.interactor";
import { ReconcileRoutineRunsInteractor } from "../reconcile-routine-runs.interactor";
import { UpsertRoutineInteractor } from "../upsert-routine.interactor";
import { PruneRoutineRunsInteractor } from "../prune-routine-runs.interactor";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { WebhookEventSchema } from "@/features/webhook/webhook.schema";
import { ROUTINE_RUN_PRUNE_BATCH_LIMIT, type RoutineCountLimit } from "../routine-run-limits";
import { unwindFailure } from "@/core/validation/failure-unwind";
import { runWithTenant } from "@/core/decorators/tenant-context";
import { ForbiddenError } from "@/core/errors/app-errors";

const ROUTINE_ID = "00000000-0000-4000-8000-000000000001";
const RUN_ID = "00000000-0000-4000-8000-000000000002";

afterEach(() => {
  Object.assign(MOCK_ENV_MODULE.env, {
    HOSTED_AI_OPERATOR_CONTROLS_ENABLED: false,
    HOSTED_AI_PROVIDER_WORK_PAUSED: false,
  });
});

function eventServiceStub() {
  return { publish: vi.fn().mockResolvedValue(undefined) } as never;
}

function readOwnRoutineUser() {
  return {
    ...createMockUserWithPermissions([{ resource: Resource.routines, action: Action.readOwn }]),
    id: mockUser.id,
    companyId: mockUser.companyId,
  };
}

function issuesOf(input: unknown) {
  const result = UpsertRoutineSchema.safeParse(input);
  if (result.success) return [];

  return result.error.issues.map((issue) => ({
    error: issue.code === "custom" ? issue.params?.error : undefined,
    path: issue.path,
  }));
}

describe("UpsertRoutineSchema", () => {
  it("requires the core fields when creating", () => {
    expect(issuesOf({})).toEqual([
      { error: CustomErrorCode.mustNotBeBlank, path: ["name"] },
      { error: CustomErrorCode.mustNotBeBlank, path: ["prompt"] },
      { error: CustomErrorCode.mustNotBeBlank, path: ["triggerKind"] },
    ]);
  });

  it("requires a schedule for a scheduled routine", () => {
    expect(issuesOf({ name: "Daily", prompt: "Summarise", triggerKind: "schedule" })).toEqual([
      {
        error: CustomErrorCode.routineScheduleRequired,
        path: ["cronExpression"],
      },
    ]);
  });

  it("requires at least one event for an event routine", () => {
    expect(
      issuesOf({
        name: "React",
        prompt: "Do",
        triggerKind: "event",
        triggerEvents: [],
      }),
    ).toEqual([
      {
        error: CustomErrorCode.routineTriggerEventsRequired,
        path: ["triggerEvents"],
      },
    ]);
  });

  it("excludes messaging deletions that lack an access snapshot while keeping soft-deleted messages", () => {
    expect(WebhookEventSchema.options).toEqual(
      expect.arrayContaining(["messaging.email.deleted", "messaging.chat.deleted"]),
    );
    expect(ROUTINE_TRIGGER_EVENTS).toContain("messaging.message.deleted");
    expect(ROUTINE_TRIGGER_EVENTS).not.toContain("messaging.email.deleted");
    expect(ROUTINE_TRIGGER_EVENTS).not.toContain("messaging.chat.deleted");

    const routine = {
      name: "Deletion watcher",
      prompt: "Summarise the deletion",
      triggerKind: "event",
    } as const;
    expect(
      UpsertRoutineSchema.safeParse({
        ...routine,
        triggerEvents: ["messaging.message.deleted"],
      }).success,
    ).toBe(true);
    expect(
      UpsertRoutineSchema.safeParse({
        ...routine,
        triggerEvents: ["messaging.email.deleted"],
      }).success,
    ).toBe(false);
    expect(
      UpsertRoutineSchema.safeParse({
        ...routine,
        triggerEvents: ["messaging.chat.deleted"],
      }).success,
    ).toBe(false);
  });

  it("accepts only events that are still emitted", () => {
    const retired = "deal.updated";
    expect(ROUTINE_TRIGGER_EVENTS).not.toContain(retired);
    const routine = {
      name: "Deal watcher",
      prompt: "Summarise the change",
      triggerKind: "event",
    } as const;
    expect(UpsertRoutineSchema.safeParse({ ...routine, triggerEvents: [retired] }).success).toBe(false);
    expect(
      UpsertRoutineSchema.safeParse({
        id: ROUTINE_ID,
        triggerEvents: [retired],
      }).success,
    ).toBe(false);
    expect(
      UpsertRoutineSchema.safeParse({
        ...routine,
        triggerEvents: ["messaging.message.received"],
      }).success,
    ).toBe(true);
    expect(RoutineDtoSchema.shape.triggerEvents.safeParse([retired]).success).toBe(false);
    expect(RoutineRunDtoSchema.shape.triggerEvent.safeParse(retired).success).toBe(false);
  });

  it("rejects an unparseable cron expression", () => {
    expect(
      issuesOf({
        name: "Bad",
        prompt: "Do",
        triggerKind: "schedule",
        cronExpression: "not a cron",
      }),
    ).toEqual([
      {
        error: CustomErrorCode.routineScheduleInvalid,
        path: ["cronExpression"],
      },
    ]);
  });

  it("rejects a schedule that breaches the interval floor", () => {
    expect(
      issuesOf({
        name: "Hot",
        prompt: "Do",
        triggerKind: "schedule",
        cronExpression: "* * * * *",
      }),
    ).toEqual([
      {
        error: CustomErrorCode.routineScheduleTooFrequent,
        path: ["cronExpression"],
      },
    ]);
  });

  it("rejects a clustered schedule whose average gap looks acceptable", () => {
    expect(
      issuesOf({
        name: "Burst",
        prompt: "Do",
        triggerKind: "schedule",
        cronExpression: "0,1 9 * * *",
      }),
    ).toEqual([
      {
        error: CustomErrorCode.routineScheduleTooFrequent,
        path: ["cronExpression"],
      },
    ]);
  });

  it("rejects an unknown time zone", () => {
    expect(
      issuesOf({
        name: "Zoned",
        prompt: "Do",
        triggerKind: "schedule",
        cronExpression: "0 9 * * *",
        timezone: "Mars/Olympus",
      }),
    ).toEqual([{ error: CustomErrorCode.routineTimeZoneInvalid, path: ["timezone"] }]);
  });

  it("accepts a complete scheduled routine", () => {
    expect(
      UpsertRoutineSchema.safeParse({
        name: "Daily digest",
        prompt: "Summarise yesterday",
        triggerKind: "schedule",
        cronExpression: "0 9 * * *",
        timezone: "Europe/Berlin",
      }).success,
    ).toBe(true);
  });

  it("allows a partial update without re-sending the schedule", () => {
    expect(UpsertRoutineSchema.safeParse({ id: ROUTINE_ID, enabled: false }).success).toBe(true);
  });
});

function routineFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: ROUTINE_ID,
    ownerUserId: mockUser.id,
    owner: {
      id: mockUser.id,
      firstName: mockUser.firstName,
      lastName: mockUser.lastName,
      avatarUrl: mockUser.avatarUrl,
      status: "active",
    },
    name: "Daily digest",
    prompt: "Summarise yesterday",
    enabled: true,
    triggerKind: "schedule",
    cronExpression: "0 9 * * *",
    timezone: "UTC",
    triggerEvents: [],
    triggerFilters: [],
    debounceSeconds: 300,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: null,
    disabledReason: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("RunRoutineNowInteractor", () => {
  beforeEach(() => vi.clearAllMocks());

  function fixtures(overrides: Record<string, unknown> = {}) {
    const repo = {
      getRoutineByIdOrThrow: vi.fn().mockResolvedValue(routineFixture(overrides)),
      createManualRoutineRunOrThrow: vi.fn().mockResolvedValue({
        id: RUN_ID,
        companyId: mockUser.companyId,
        executedByUserId: mockUser.id,
      }),
    };
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };
    const usage = {
      getUsageSummary: vi.fn().mockResolvedValue({ blockedReason: null }),
    };

    return { repo, background, usage };
  }

  it("starts a manual test for a scheduled routine", async () => {
    const { repo, background, usage } = fixtures();

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result).toEqual({ ok: true, data: RUN_ID });
    expect(repo.createManualRoutineRunOrThrow).toHaveBeenCalledWith(ROUTINE_ID, mockUser.id, expect.any(Date));
    expect(background.dispatch).toHaveBeenCalledWith("run-routine", {
      routineRunId: RUN_ID,
      companyId: mockUser.companyId,
      ownerUserId: mockUser.id,
    });
  });

  it("keeps manual tests update-gated for a read-own routine owner", async () => {
    const { repo, background, usage } = fixtures();

    await expect(
      runWithTenant(readOwnRoutineUser(), () =>
        new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({ id: ROUTINE_ID }),
      ),
    ).rejects.toThrow(ForbiddenError);
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("rejects a context-free manual test for an event routine", async () => {
    const { repo, background, usage } = fixtures({ triggerKind: "event" });

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected the event routine test to be rejected");
    expect(result.error.issues[0]).toMatchObject({
      path: ["id"],
      params: {
        error: CustomErrorCode.routineRunNowRequiresSchedule,
        kind: "conflict",
      },
    });
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("does not let a non-owner administrator test a routine", async () => {
    const { repo, background, usage } = fixtures({
      ownerUserId: "00000000-0000-4000-8000-000000000099",
      triggerKind: "event",
    });

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected the non-owner routine test to be rejected");
    expect(result.error.issues[0]).toMatchObject({
      params: {
        error: CustomErrorCode.routineRunNotOwner,
        kind: "authorization",
      },
    });
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("requires an active scheduled routine before spending credits on a test", async () => {
    const { repo, background, usage } = fixtures({ enabled: false });

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected the paused routine test to be rejected");
    expect(result.error.issues[0]).toMatchObject({
      path: ["id"],
      params: {
        error: CustomErrorCode.routineTestRequiresEnabled,
        kind: "conflict",
      },
    });
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("refuses a manual run before queuing when hosted AI work is paused", async () => {
    Object.assign(MOCK_ENV_MODULE.env, {
      HOSTED_AI_OPERATOR_CONTROLS_ENABLED: true,
      HOSTED_AI_PROVIDER_WORK_PAUSED: true,
    });
    const { repo, background, usage } = fixtures();

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected paused AI work to refuse the manual run");
    expect(result.error.issues[0]).toMatchObject({
      path: ["id"],
      params: {
        error: CustomErrorCode.routineAiWorkPaused,
        kind: "unavailable",
      },
    });
    expect(usage.getUsageSummary).not.toHaveBeenCalled();
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("refuses a manual run before queuing when credits are exhausted", async () => {
    const { repo, background, usage } = fixtures();
    usage.getUsageSummary.mockResolvedValue({
      blockedReason: "credits_exhausted",
    });

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected insufficient credits to refuse the manual run");
    expect(result.error.issues[0]).toMatchObject({
      path: ["id"],
      params: { error: CustomErrorCode.agentLimitReached, kind: "rate_limit" },
    });
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("tells a self-hosted instance that routines run on cloud instead of reporting an outage", async () => {
    const { repo, background, usage } = fixtures();
    usage.getUsageSummary.mockResolvedValue({ blockedReason: "self_hosted" });

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected a self-hosted instance to refuse the manual run");
    expect(result.error.issues[0]).toMatchObject({
      path: ["id"],
      params: { error: CustomErrorCode.routinesRequireCloud, kind: "unavailable" },
    });
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("refuses a manual run owned by an inactive member", async () => {
    const { repo, background, usage } = fixtures({
      owner: { ...routineFixture().owner, status: "inactive" },
    });

    const result = await new RunRoutineNowInteractor(repo as never, background as never, usage as never).invoke({
      id: ROUTINE_ID,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected an inactive owner to refuse the manual run");
    expect(result.error.issues[0]).toMatchObject({
      path: ["id"],
      params: {
        error: CustomErrorCode.routineOwnerIneligible,
        kind: "conflict",
      },
    });
    expect(repo.createManualRoutineRunOrThrow).not.toHaveBeenCalled();
    expect(background.dispatch).not.toHaveBeenCalled();
  });
});

describe("FailRoutineRunInteractor", () => {
  beforeEach(() => vi.clearAllMocks());

  function fixtures(executedByUserId = mockUser.id) {
    const repo = {
      findRoutineRunForStartUnscoped: vi.fn().mockResolvedValue({
        id: RUN_ID,
        executedByUserId,
        status: "queued",
        routine: { id: ROUTINE_ID },
      }),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    return { repo, interactor: new FailRoutineRunInteractor(repo as never) };
  }

  it("does not let a stale workflow payload block another executor's run", async () => {
    const { repo, interactor } = fixtures("00000000-0000-4000-8000-000000000099");

    await interactor.invoke({
      routineRunId: RUN_ID,
      expectedExecutorUserId: mockUser.id,
      reason: "startFailed",
    });

    expect(repo.settleRoutineRunUnscoped).not.toHaveBeenCalled();
  });

  it("blocks a queued run when its snapshotted executor cannot start it", async () => {
    const { repo, interactor } = fixtures();

    await interactor.invoke({
      routineRunId: RUN_ID,
      expectedExecutorUserId: mockUser.id,
      reason: "ownerInactive",
    });

    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith({
      routineRunId: RUN_ID,
      routineId: ROUTINE_ID,
      expectedStatus: "queued",
      expectedTurnRequestId: null,
      status: "blocked",
      error: "ownerInactive",
      now: expect.any(Date),
    });
  });

  it("blocks a claimed run only while it still has no admitted turn", async () => {
    const { repo, interactor } = fixtures();
    repo.findRoutineRunForStartUnscoped.mockResolvedValue({
      id: RUN_ID,
      executedByUserId: mockUser.id,
      status: "running",
      routine: { id: ROUTINE_ID },
    });

    await interactor.invoke({
      routineRunId: RUN_ID,
      expectedExecutorUserId: mockUser.id,
      reason: "startFailed",
    });

    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith({
      routineRunId: RUN_ID,
      routineId: ROUTINE_ID,
      expectedStatus: "running",
      expectedTurnRequestId: null,
      status: "blocked",
      error: "startFailed",
      now: expect.any(Date),
    });
  });
});

function startFixtures(
  overrides: {
    run?: Record<string, unknown>;
    routine?: Record<string, unknown>;
  } = {},
) {
  const claimedRoutine = routineFixture(overrides.routine);
  const repo = {
    findRoutineRunForStartUnscoped: vi.fn().mockResolvedValue({
      id: RUN_ID,
      companyId: mockUser.companyId,
      executedByUserId: mockUser.id,
      status: "queued",
      triggerEvent: null,
      triggerEntityId: null,
      triggerPayload: null,
      untrustedOrigin: false,
      routine: claimedRoutine,
      ...overrides.run,
    }),
    countRecentRoutineRunsUnscoped: vi.fn().mockResolvedValue(0),
    findCustomColumnLabelsUnscoped: vi.fn().mockResolvedValue({}),
    claimQueuedRoutineRunForOwnerUnscoped: vi.fn().mockResolvedValue({ routine: claimedRoutine }),
    settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
  };
  const conversations = {
    createAndLinkRoutineConversationForRun: vi.fn().mockResolvedValue(undefined),
    releaseUnstartedRoutineConversationForRetry: vi.fn().mockResolvedValue(undefined),
    deleteUnusedAgentConversation: vi.fn().mockResolvedValue(undefined),
  };
  const filterMatcher = {
    currentUserTrigger: vi
      .fn()
      .mockImplementation(({ triggerPayload }: { triggerPayload: unknown }) =>
        Promise.resolve({ payload: triggerPayload }),
      ),
    matchesUserUnscoped: vi.fn().mockResolvedValue(true),
  };
  const sendAgentMessage = {
    invokeRoutine: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        disposition: "run",
        conversationId: "00000000-0000-4000-8000-000000000009",
        turnRequestId: "00000000-0000-4000-8000-00000000000a",
      },
    }),
  };

  return { repo, conversations, sendAgentMessage, filterMatcher };
}

function recordTriggerEnvelope(fields: Array<{ fieldId: string; label: string }>) {
  return {
    id: "00000000-0000-4000-8000-0000000000e1",
    companyId: mockUser.companyId,
    event: "record.updated",
    timestamp: "2026-01-01T00:00:00.000Z",
    actorId: mockUser.id,
    data: {
      causeId: "cause-1",
      cause: { kind: "mutation" },
      record: {
        ref: {
          typeId: "00000000-0000-4000-8000-0000000000e2",
          recordId: "00000000-0000-4000-8000-0000000000e3",
        },
        schemaRevision: 1,
        beforeVersion: 1,
        afterVersion: 2,
        assignments: null,
        identities: null,
        links: [],
        related: [],
        fields: fields.map(({ fieldId, label }) => ({
          fieldId,
          before: null,
          after: {
            fieldId,
            label,
            valueType: "text",
            options: [],
            value: { state: "restricted" },
          },
        })),
      },
    },
  };
}

describe("StartRoutineRunInteractor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("records adminPaused when hosted AI work is paused before agent admission", async () => {
    Object.assign(MOCK_ENV_MODULE.env, {
      HOSTED_AI_OPERATOR_CONTROLS_ENABLED: true,
      HOSTED_AI_PROVIDER_WORK_PAUSED: true,
    });
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    expect(await interactor.invoke({ routineRunId: RUN_ID })).toEqual({
      ok: true,
      data: { started: false, reason: "platformPaused" },
    });
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ status: "blocked", error: "platformPaused" }),
    );
    expect(conversations.createAndLinkRoutineConversationForRun).not.toHaveBeenCalled();
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("builds the prompt from the trigger as re-read under the owner's current access, not the admission copy", async () => {
    const visible = {
      fieldId: "00000000-0000-4000-8000-0000000000f1",
      label: "Stage",
    };
    const revoked = {
      fieldId: "00000000-0000-4000-8000-0000000000f2",
      label: "Confidential margin",
    };
    const admitted = recordTriggerEnvelope([visible, revoked]);
    const current = recordTriggerEnvelope([visible]);
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      run: {
        triggerEvent: "record.updated",
        triggerEntityId: admitted.data.record.ref.recordId,
        triggerPayload: admitted,
      },
    });
    filterMatcher.currentUserTrigger.mockResolvedValue({ payload: current });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    expect(await interactor.invoke({ routineRunId: RUN_ID })).toEqual({
      ok: true,
      data: { started: true },
    });
    expect(filterMatcher.currentUserTrigger).toHaveBeenCalledWith(
      expect.objectContaining({ triggerPayload: admitted }),
    );
    const text = String(sendAgentMessage.invokeRoutine.mock.calls[0]?.[0]?.text);
    expect(text).toContain(visible.fieldId);
    expect(text).toContain("Stage");
    expect(text).not.toContain(revoked.fieldId);
    expect(text).not.toContain("Confidential margin");
  });

  it("starts the turn in a routine-origin conversation, in the routine's time zone", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      routine: { timezone: "Europe/Berlin" },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({ ok: true, data: { started: true } });
    expect(conversations.createAndLinkRoutineConversationForRun).toHaveBeenCalledWith(
      expect.objectContaining({
        routineRunId: RUN_ID,
        title: "Daily digest",
        creditCeilingMicrocents: 10_000_000,
      }),
    );
    expect(sendAgentMessage.invokeRoutine).toHaveBeenCalledWith(
      expect.objectContaining({ clientRequestId: RUN_ID, timeZone: "Europe/Berlin" }),
      { untrustedOrigin: false },
    );
    expect(conversations.createAndLinkRoutineConversationForRun).toHaveBeenCalledBefore(sendAgentMessage.invokeRoutine);
  });

  it("caps every routine run at the fixed ten-credit ceiling", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await interactor.invoke({ routineRunId: RUN_ID });

    expect(conversations.createAndLinkRoutineConversationForRun).toHaveBeenCalledWith(
      expect.objectContaining({ creditCeilingMicrocents: 10_000_000 }),
    );
  });

  it("lets a read-own routine owner start an admitted background run", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await runWithTenant(readOwnRoutineUser(), () => interactor.invoke({ routineRunId: RUN_ID }));

    expect(result).toEqual({ ok: true, data: { started: true } });
    expect(sendAgentMessage.invokeRoutine).toHaveBeenCalledOnce();
  });

  it("does not send when the run cannot be atomically linked to its routine conversation", async () => {
    const { conversations, repo, sendAgentMessage, filterMatcher } = startFixtures();
    conversations.createAndLinkRoutineConversationForRun.mockRejectedValue(new Error("Routine run changed"));
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await expect(interactor.invoke({ routineRunId: RUN_ID })).rejects.toThrow("Routine run changed");

    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
    expect(conversations.deleteUnusedAgentConversation).not.toHaveBeenCalled();
  });

  it("uses the configuration returned by the atomic claim instead of the stale preflight read", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      run: {
        routine: routineFixture({
          name: "Old name",
          prompt: "Old prompt",
        }),
      },
      routine: {
        name: "Claimed name",
        prompt: "Claimed prompt",
      },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await interactor.invoke({ routineRunId: RUN_ID });

    expect(conversations.createAndLinkRoutineConversationForRun).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Claimed name",
        creditCeilingMicrocents: 10_000_000,
      }),
    );
    expect(sendAgentMessage.invokeRoutine).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining("Claimed prompt"),
      }),
      { untrustedOrigin: false },
    );
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining("Old prompt") }),
    );
  });

  it("does not start a run that is no longer queued", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({ run: { status: "running" } });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "runNotQueued" },
    });
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("does not spend credits when a stale workflow payload names a different executor", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      run: { executedByUserId: "00000000-0000-4000-8000-000000000099" },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "executorMismatch" },
    });
    expect(repo.claimQueuedRoutineRunForOwnerUnscoped).not.toHaveBeenCalled();
    expect(conversations.createAndLinkRoutineConversationForRun).not.toHaveBeenCalled();
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("skips a disabled routine", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({ routine: { enabled: false } });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "routineDisabled" },
    });
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("enforces the hourly run ceiling", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    repo.countRecentRoutineRunsUnscoped.mockResolvedValue(5);
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "hourlyRunLimit" },
    });
  });

  it("refuses to spend anything when the run was already claimed by another dispatch", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    repo.claimQueuedRoutineRunForOwnerUnscoped.mockResolvedValue("runNotQueued");
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "runAlreadyClaimed" },
    });
    expect(conversations.createAndLinkRoutineConversationForRun).not.toHaveBeenCalled();
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("does not spend anything when the routine trigger changed before the queued run was claimed", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    repo.claimQueuedRoutineRunForOwnerUnscoped.mockResolvedValue("triggerChanged");
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "triggerChanged" },
    });
    expect(conversations.createAndLinkRoutineConversationForRun).not.toHaveBeenCalled();
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("caps every routine turn with the platform credit ceiling", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await interactor.invoke({ routineRunId: RUN_ID });

    expect(conversations.createAndLinkRoutineConversationForRun).toHaveBeenCalledWith(
      expect.objectContaining({ creditCeilingMicrocents: 10_000_000 }),
    );
  });

  it("returns a capacity-limited run to the queue instead of skipping it", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockResolvedValue({
      ok: true,
      data: {
        disposition: "atCapacity",
        conversationId: "00000000-0000-4000-8000-000000000009",
        retryAllowed: true,
      },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "agentAtCapacity" },
    });
    expect(conversations.releaseUnstartedRoutineConversationForRetry).toHaveBeenCalledWith({
      routineRunId: RUN_ID,
      conversationId: expect.any(String),
    });
    expect(repo.settleRoutineRunUnscoped).not.toHaveBeenCalled();
  });

  it("skips a run whose record no longer matches the routine's conditions", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      run: { triggerEvent: "record.updated", triggerEntityId: "contact-1" },
      routine: {
        triggerFilters: [{ field: "stage", operator: "equals", value: "won" }],
      },
    });
    filterMatcher.currentUserTrigger.mockResolvedValue(null);
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "filtersNotMatched" },
    });
    expect(repo.claimQueuedRoutineRunForOwnerUnscoped).toHaveBeenCalled();
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("rechecks record visibility even when an event routine has no filters", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      run: { triggerEvent: "record.updated", triggerEntityId: "contact-1" },
    });
    filterMatcher.currentUserTrigger.mockResolvedValue(null);
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(filterMatcher.currentUserTrigger).toHaveBeenCalledWith({
      event: "record.updated",
      entityId: "contact-1",
      triggerPayload: null,
      filters: [],
      recordQuery: undefined,
      subscriptionId: ROUTINE_ID,
    });
    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "filtersNotMatched" },
    });
    expect(sendAgentMessage.invokeRoutine).not.toHaveBeenCalled();
  });

  it("fails a filtered deleted-record trigger closed when its required deletion snapshot is missing", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures({
      run: { triggerEvent: "record.deleted", triggerEntityId: "contact-1" },
      routine: {
        triggerFilters: [{ field: "stage", operator: "equals", value: "won" }],
      },
    });
    filterMatcher.currentUserTrigger.mockResolvedValue(null);
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(filterMatcher.currentUserTrigger).toHaveBeenCalledWith({
      event: "record.deleted",
      entityId: "contact-1",
      triggerPayload: null,
      filters: [{ field: "stage", operator: "equals", value: "won" }],
      recordQuery: undefined,
      subscriptionId: ROUTINE_ID,
    });
    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "filtersNotMatched" },
    });
  });

  it("discards the empty conversation when the agent refuses to start", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockResolvedValue({
      ok: false,
      error: { issues: [{ message: "You have used all your AI credits." }] },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await interactor.invoke({ routineRunId: RUN_ID });

    expect(conversations.deleteUnusedAgentConversation).toHaveBeenCalledWith(
      conversations.createAndLinkRoutineConversationForRun.mock.calls[0][0].conversationId,
    );
  });

  it("discards the empty conversation when the agent throws", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockRejectedValue(new Error("transaction expired"));
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await expect(interactor.invoke({ routineRunId: RUN_ID })).rejects.toThrow("transaction expired");
    expect(conversations.deleteUnusedAgentConversation).toHaveBeenCalledWith(
      conversations.createAndLinkRoutineConversationForRun.mock.calls[0][0].conversationId,
    );
  });

  it("keeps the conversation when the turn actually starts", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    await interactor.invoke({ routineRunId: RUN_ID });

    expect(conversations.deleteUnusedAgentConversation).not.toHaveBeenCalled();
  });

  it("records a blocked run under the error code the agent failed with", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockResolvedValue({
      ok: false,
      error: {
        issues: [
          {
            code: "custom",
            message: "You have used all your AI credits.",
            params: { error: CustomErrorCode.agentLimitReached },
          },
        ],
      },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "agentLimitReached" },
    });
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "blocked",
        error: "agentLimitReached",
      }),
    );
  });

  it("preserves the hosted AI unavailable code on a blocked run", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockResolvedValue({
      ok: false,
      error: {
        issues: [
          {
            code: "custom",
            params: { error: CustomErrorCode.agentServiceUnavailable },
          },
        ],
      },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    expect(await interactor.invoke({ routineRunId: RUN_ID })).toEqual({
      ok: true,
      data: { started: false, reason: "agentServiceUnavailable" },
    });
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "blocked",
        error: "agentServiceUnavailable",
      }),
    );
  });

  it("never stores a rendered sentence when the failure carries no code", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockResolvedValue({
      ok: false,
      error: {
        issues: [{ code: "custom", message: "Routines require a paid plan." }],
      },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "startFailed" },
    });
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({ status: "blocked", error: "startFailed" }),
    );
  });

  it("records a skipped run under a translatable reason when the agent declines the turn", async () => {
    const { repo, conversations, sendAgentMessage, filterMatcher } = startFixtures();
    sendAgentMessage.invokeRoutine.mockResolvedValue({
      ok: true,
      data: { disposition: "running" },
    });
    const interactor = new StartRoutineRunInteractor(
      repo as never,
      conversations as never,
      sendAgentMessage as never,
      filterMatcher as never,
    );

    const result = await interactor.invoke({ routineRunId: RUN_ID });

    expect(result).toEqual({
      ok: true,
      data: { started: false, reason: "agentAlreadyRunning" },
    });
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "skipped",
        error: "agentAlreadyRunning",
      }),
    );
  });
});

describe("SweepDueRoutinesInteractor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("claims a due routine and dispatches its run", async () => {
    const repo = {
      findDueRoutinesUnscoped: vi.fn().mockResolvedValue([
        {
          id: ROUTINE_ID,
          companyId: mockUser.companyId,
          ownerUserId: mockUser.id,
          nextRunAt: new Date(),
          triggerKind: "schedule",
        },
      ]),
      claimDueRoutineUnscoped: vi.fn().mockResolvedValue({
        id: RUN_ID,
        companyId: mockUser.companyId,
        executedByUserId: mockUser.id,
      }),
      findStaleQueuedRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      findOwnersWithRunningRunsUnscoped: vi.fn().mockResolvedValue([]),
    };
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };

    const result = await new SweepDueRoutinesInteractor(repo as never, background as never).invoke();

    expect(result).toEqual({ claimed: 1, redispatched: 0, reconciling: 0 });
    expect(background.dispatch).toHaveBeenCalledWith("run-routine", {
      routineRunId: RUN_ID,
      companyId: mockUser.companyId,
      ownerUserId: mockUser.id,
    });
  });

  it("does not dispatch when another sweep already claimed the occurrence", async () => {
    const repo = {
      findDueRoutinesUnscoped: vi.fn().mockResolvedValue([
        {
          id: ROUTINE_ID,
          companyId: mockUser.companyId,
          ownerUserId: mockUser.id,
          nextRunAt: new Date(),
          triggerKind: "schedule",
        },
      ]),
      claimDueRoutineUnscoped: vi.fn().mockResolvedValue(null),
      findStaleQueuedRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      findOwnersWithRunningRunsUnscoped: vi.fn().mockResolvedValue([]),
    };
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };

    const result = await new SweepDueRoutinesInteractor(repo as never, background as never).invoke();

    expect(result.claimed).toBe(0);
    expect(background.dispatch).not.toHaveBeenCalled();
  });

  it("redispatches a queued run whose after-commit dispatch was lost", async () => {
    const repo = {
      findDueRoutinesUnscoped: vi.fn().mockResolvedValue([]),
      claimDueRoutineUnscoped: vi.fn(),
      findStaleQueuedRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        {
          id: RUN_ID,
          companyId: mockUser.companyId,
          executedByUserId: mockUser.id,
        },
      ]),
      findOwnersWithRunningRunsUnscoped: vi.fn().mockResolvedValue([]),
    };
    const background = { dispatch: vi.fn().mockResolvedValue(undefined) };

    const result = await new SweepDueRoutinesInteractor(repo as never, background as never).invoke();

    expect(result.redispatched).toBe(1);
    expect(background.dispatch).toHaveBeenCalledWith("run-routine", expect.objectContaining({ routineRunId: RUN_ID }));
  });
});

describe("ReconcileRoutineRunsInteractor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("leaves the global orphan sweep to the unscoped cron pass", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readTurnOutcomeUnscoped: vi.fn(),
      findOrphanedRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue([]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    await new ReconcileRoutineRunsInteractor(repo as never).invoke({
      ownerUserId: mockUser.id,
    });

    expect(repo.findRunningRoutineRunsUnscoped).toHaveBeenCalledWith(expect.any(Number), mockUser.id);
    expect(repo.findOrphanedRunningRoutineRunsUnscoped).not.toHaveBeenCalled();

    await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(repo.findOrphanedRunningRoutineRunsUnscoped).toHaveBeenCalledTimes(1);
  });

  it("settles a run whose turn reached a terminal state", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        {
          id: RUN_ID,
          routineId: ROUTINE_ID,
          executedByUserId: mockUser.id,
          turnRequestId: "turn-1",
          conversationId: "conv-1",
        },
      ]),
      readTurnOutcomeUnscoped: vi.fn().mockResolvedValue({
        status: "succeeded",
        terminalCode: "completed",
        settled: true,
        chargedMicrocents: 3_000_000,
        summary: "There are 42 contacts.",
      }),
      findOrphanedRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue([]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    const result = await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(result).toEqual({ settled: 1 });
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "succeeded",
        chargedMicrocents: 3_000_000,
        summary: "There are 42 contacts.",
      }),
    );
  });

  it("frees a run abandoned between claiming it and recording its turn", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readTurnOutcomeUnscoped: vi.fn(),
      findOrphanedRunningRoutineRunsUnscoped: vi
        .fn()
        .mockResolvedValue([{ id: RUN_ID, routineId: ROUTINE_ID, executedByUserId: mockUser.id }]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue([]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    const result = await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(result).toEqual({ settled: 1 });
    expect(repo.readTurnOutcomeUnscoped).not.toHaveBeenCalled();
    expect(repo.settleRoutineRunUnscoped).toHaveBeenCalledWith(
      expect.objectContaining({
        routineRunId: RUN_ID,
        status: "failed",
        error: "startAbandoned",
        expectedTurnRequestId: null,
      }),
    );
  });

  it("pauses a routine whose last three runs all failed, so it stops spending credits", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        {
          id: RUN_ID,
          routineId: ROUTINE_ID,
          executedByUserId: mockUser.id,
          turnRequestId: "turn-1",
          conversationId: "conv-1",
        },
      ]),
      readTurnOutcomeUnscoped: vi.fn().mockResolvedValue({
        status: "failed",
        terminalCode: "error",
        settled: true,
        chargedMicrocents: 1_000_000,
        summary: null,
      }),
      findOrphanedRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue(["failed", "failed", "failed"]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(repo.disableRoutineUnscoped).toHaveBeenCalledWith(ROUTINE_ID, "repeatedFailures", mockUser.id);
    expect(repo.readRecentRoutineRunOutcomesUnscoped).toHaveBeenCalledWith(ROUTINE_ID, mockUser.id, 3);
  });

  it("leaves a routine running when a success breaks the failure streak", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        {
          id: RUN_ID,
          routineId: ROUTINE_ID,
          executedByUserId: mockUser.id,
          turnRequestId: "turn-1",
          conversationId: "conv-1",
        },
      ]),
      readTurnOutcomeUnscoped: vi.fn().mockResolvedValue({
        status: "failed",
        terminalCode: "error",
        settled: true,
        chargedMicrocents: 1_000_000,
        summary: null,
      }),
      findOrphanedRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue(["failed", "succeeded", "failed"]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(repo.disableRoutineUnscoped).not.toHaveBeenCalled();
  });

  it("waits for a full streak before pausing a routine that has only just started failing", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        {
          id: RUN_ID,
          routineId: ROUTINE_ID,
          executedByUserId: mockUser.id,
          turnRequestId: "turn-1",
          conversationId: "conv-1",
        },
      ]),
      readTurnOutcomeUnscoped: vi.fn().mockResolvedValue({
        status: "failed",
        terminalCode: "error",
        settled: true,
        chargedMicrocents: 1_000_000,
        summary: null,
      }),
      findOrphanedRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue(["failed", "failed"]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(repo.disableRoutineUnscoped).not.toHaveBeenCalled();
  });

  it("leaves a run alone while its turn is still in flight", async () => {
    const repo = {
      findRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        {
          id: RUN_ID,
          routineId: ROUTINE_ID,
          executedByUserId: mockUser.id,
          turnRequestId: "turn-1",
          conversationId: "conv-1",
        },
      ]),
      readTurnOutcomeUnscoped: vi.fn().mockResolvedValue({
        status: "running",
        terminalCode: null,
        settled: false,
        chargedMicrocents: 0,
        summary: null,
      }),
      findOrphanedRunningRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      readRecentRoutineRunOutcomesUnscoped: vi.fn().mockResolvedValue([]),
      disableRoutineUnscoped: vi.fn().mockResolvedValue(undefined),
      settleRoutineRunUnscoped: vi.fn().mockResolvedValue(true),
    };

    const result = await new ReconcileRoutineRunsInteractor(repo as never).invoke();

    expect(result).toEqual({ settled: 0 });
    expect(repo.settleRoutineRunUnscoped).not.toHaveBeenCalled();
  });
});

describe("PruneRoutineRunsInteractor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes expired runs and the conversations that only existed to hold them", async () => {
    const repo = {
      findExpiredRoutineRunsUnscoped: vi.fn().mockResolvedValue([
        { id: "run-1", conversationId: "conv-1" },
        { id: "run-2", conversationId: null },
      ]),
      deleteRoutineRunsUnscoped: vi.fn().mockResolvedValue(2),
    };

    const result = await new PruneRoutineRunsInteractor(repo as never).invoke({
      now: new Date("2026-09-02T00:00:00Z"),
    });

    expect(result).toEqual({ pruned: 2 });
    expect(repo.deleteRoutineRunsUnscoped).toHaveBeenCalledWith(["run-1", "run-2"]);
    expect(repo.findExpiredRoutineRunsUnscoped.mock.calls[0][0]).toEqual(new Date("2026-06-04T00:00:00Z"));
  });

  it("keeps deleting in batches until no expired run is left, so more than one batch a day still meets the retention", async () => {
    const batch = (prefix: string, size: number) =>
      Array.from({ length: size }, (_, index) => ({ id: `${prefix}-${index}`, conversationId: null }));
    const repo = {
      findExpiredRoutineRunsUnscoped: vi
        .fn()
        .mockResolvedValueOnce(batch("a", ROUTINE_RUN_PRUNE_BATCH_LIMIT))
        .mockResolvedValueOnce(batch("b", ROUTINE_RUN_PRUNE_BATCH_LIMIT))
        .mockResolvedValueOnce(batch("c", 3))
        .mockResolvedValue([]),
      deleteRoutineRunsUnscoped: vi.fn((ids: string[]) => Promise.resolve(ids.length)),
    };

    const result = await new PruneRoutineRunsInteractor(repo as never).invoke();

    expect(result).toEqual({ pruned: 2 * ROUTINE_RUN_PRUNE_BATCH_LIMIT + 3 });
    expect(repo.deleteRoutineRunsUnscoped).toHaveBeenCalledTimes(3);
  });

  it("stops when a batch deletes nothing, so a run that cannot be deleted does not loop forever", async () => {
    const repo = {
      findExpiredRoutineRunsUnscoped: vi.fn().mockResolvedValue([{ id: "stuck", conversationId: null }]),
      deleteRoutineRunsUnscoped: vi.fn().mockResolvedValue(0),
    };

    await expect(new PruneRoutineRunsInteractor(repo as never).invoke()).resolves.toEqual({ pruned: 0 });
    expect(repo.deleteRoutineRunsUnscoped).toHaveBeenCalledOnce();
  });

  it("does nothing when no run is old enough", async () => {
    const repo = {
      findExpiredRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
      deleteRoutineRunsUnscoped: vi.fn().mockResolvedValue(undefined),
    };

    const result = await new PruneRoutineRunsInteractor(repo as never).invoke();

    expect(result).toEqual({ pruned: 0 });
    expect(repo.deleteRoutineRunsUnscoped).not.toHaveBeenCalled();
  });
});

describe("per-user routine plan allowance", () => {
  const allowanceFor = async (plan: string, existingOwnedRoutines: number) => {
    const repo = {
      getRoutineByIdOrThrow: vi.fn(),
      isEligibleRoutineOwner: vi.fn().mockResolvedValue(true),
      upsertRoutineOrThrow: vi.fn().mockImplementation((_data: unknown, limit?: RoutineCountLimit) => {
        if (limit !== undefined && limit !== "unlimited" && existingOwnedRoutines >= limit)
          return Promise.reject(unwindFailure(CustomErrorCode.routineLimitReached, "conflict", [], { limit }));
        return Promise.resolve(routineFixture());
      }),
    };
    const interactor = new UpsertRoutineInteractor(
      repo as never,
      { getSubscriptionOrThrow: () => Promise.resolve({ plan }) } as never,
      eventServiceStub(),
    );

    const result = await interactor.invoke({
      name: "Plan-limited routine",
      prompt: "Summarise the pipeline.",
      triggerKind: "schedule",
      cronExpression: "0 9 * * *",
    });

    return { repo, result };
  };

  it("lets a Starter user create their first routine", async () => {
    const { repo, result } = await allowanceFor("starter", 0);

    expect(result.ok).toBe(true);
    expect(repo.upsertRoutineOrThrow).toHaveBeenCalledWith(expect.anything(), 1);
  });

  it("stops a Starter user from creating a second routine", async () => {
    const { repo, result } = await allowanceFor("starter", 1);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected the second Starter routine to be rejected");
    const issue = result.error.issues[0];
    expect(issue?.code === "custom" ? issue.params?.error : undefined).toBe(CustomErrorCode.routineLimitReached);
    expect(issue?.code === "custom" ? issue.params?.limit : undefined).toBe(1);
    expect(repo.upsertRoutineOrThrow).toHaveBeenCalledOnce();
  });

  it("lets a Pro user create their fifth routine", async () => {
    const { repo, result } = await allowanceFor("pro", 4);

    expect(result.ok).toBe(true);
    expect(repo.upsertRoutineOrThrow).toHaveBeenCalledWith(expect.anything(), 5);
  });

  it("stops a Pro user from creating a sixth routine", async () => {
    const { repo, result } = await allowanceFor("pro", 5);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected the sixth Pro routine to be rejected");
    const issue = result.error.issues[0];
    expect(issue?.code === "custom" ? issue.params?.error : undefined).toBe(CustomErrorCode.routineLimitReached);
    expect(issue?.code === "custom" ? issue.params?.limit : undefined).toBe(5);
    expect(issue?.path).toEqual([]);
    expect(repo.upsertRoutineOrThrow).toHaveBeenCalledOnce();
  });

  it("never counts for business or enterprise", async () => {
    for (const [plan, existing] of [
      ["business", 99],
      ["enterprise", 5_000],
    ] as const) {
      const { repo, result } = await allowanceFor(plan, existing);
      expect(result.ok).toBe(true);
      expect(repo.upsertRoutineOrThrow).toHaveBeenCalledWith(expect.anything(), "unlimited");
    }
  });

  it("leaves an edit alone, so a downgrade does not lock existing routines", async () => {
    const repo = {
      getRoutineByIdOrThrow: vi.fn().mockResolvedValue(routineFixture()),
      isEligibleRoutineOwner: vi.fn().mockResolvedValue(true),
      upsertRoutineOrThrow: vi.fn().mockResolvedValue(routineFixture({ name: "Renamed" })),
    };
    const interactor = new UpsertRoutineInteractor(
      repo as never,
      {
        getSubscriptionOrThrow: () => Promise.reject(new Error("must not read the plan on edit")),
      } as never,
      eventServiceStub(),
    );

    const result = await interactor.invoke({ id: ROUTINE_ID, name: "Renamed" });

    expect(result.ok).toBe(true);
    expect(repo.upsertRoutineOrThrow).toHaveBeenCalledOnce();
  });

  it("rejects an event-to-schedule partial update without a new schedule", async () => {
    const repo = {
      getRoutineByIdOrThrow: vi.fn().mockResolvedValue(
        routineFixture({
          triggerKind: "event",
          cronExpression: null,
          timezone: null,
          triggerEvents: ["record.updated"],
        }),
      ),
      isEligibleRoutineOwner: vi.fn().mockResolvedValue(true),
      upsertRoutineOrThrow: vi.fn(),
    };
    const interactor = new UpsertRoutineInteractor(
      repo as never,
      { getSubscriptionOrThrow: vi.fn() } as never,
      eventServiceStub(),
    );

    const result = await interactor.invoke({
      id: ROUTINE_ID,
      triggerKind: "schedule",
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected the schedule-less transition to be rejected");
    expect(result.error.issues[0]).toMatchObject({
      path: ["cronExpression"],
      params: { error: CustomErrorCode.routineScheduleRequired },
    });
    expect(repo.upsertRoutineOrThrow).not.toHaveBeenCalled();
  });
});
