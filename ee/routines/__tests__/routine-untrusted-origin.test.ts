import { describe, expect, it, vi } from "vitest";

import { routineTurnCausation, runInCausation } from "@/core/decorators/causation-context";
import { AutomationRunTriggerSource } from "@/features/agent-jobs/agent-job-trigger-source";
import { recordCauseBy } from "@/features/records/record-event-cause";

import { RoutineAdmission } from "../routine-admission";

const COMPANY = "00000000-0000-4000-8000-000000000011";
const OWNER = "00000000-0000-4000-8000-000000000010";
const NOW = new Date("2026-12-04T09:00:00.000Z");

function world(started: boolean | null = null) {
  const routines = {
    findEventRoutinesUnscoped: vi.fn().mockResolvedValue([{ id: "routine-1", ownerUserId: OWNER, updatedAt: NOW }]),
    admitEventRoutineRunsUnscoped: vi.fn().mockResolvedValue([]),
  };
  const match = { subscriptionId: "routine-1", subscription: { ownerUserId: OWNER, revision: 1 } };
  const reader = {
    findEventMatches: vi.fn().mockResolvedValue([{ ...match, subscriptionRevision: 1 }]),
    readEvent: vi.fn().mockResolvedValue({ id: "envelope" }),
  };
  const origin = started === null ? null : { eventStartedOutside: vi.fn().mockResolvedValue(started) };
  const admission = new RoutineAdmission(routines as never, { dispatch: vi.fn() } as never, reader as never, origin);
  const untrusted = () => routines.admitEventRoutineRunsUnscoped.mock.calls.map(([args]) => args.untrustedOrigin);
  return { admission, untrusted, origin };
}

const recordEvent = (extra: Record<string, unknown> = {}) => ({
  id: "event-1",
  companyId: COMPANY,
  kind: "record.updated",
  subjectKind: "record",
  subjectId: "record-1",
  causeId: "cause-1",
  via: null,
  payload: {
    ref: { typeId: "00000000-0000-4000-8000-0000000000b1", recordId: "00000000-0000-4000-8000-0000000000b2" },
    schemaRevision: 1,
    cause: { kind: "mutation" },
    beforeVersion: 1,
    afterVersion: 2,
    changedFieldIds: [],
    fields: [],
    assignments: null,
    identities: null,
    links: [],
  },
  ...extra,
});

describe("a routine that an event from outside started", () => {
  it("is admitted as untrusted when a message started it", async () => {
    const { admission, untrusted } = world(false);

    await admission.admit({
      id: "event-2",
      companyId: COMPANY,
      kind: "messaging.email.received",
      subjectKind: "messaging",
      subjectId: "message-1",
      actorId: null,
      createdAt: NOW,
      payload: { threadId: "00000000-0000-4000-8000-0000000000c1" },
    } as never);

    expect(untrusted()).toEqual([true]);
  });

  it("is admitted as untrusted when the record change came from outside, and trusted when a member made it", async () => {
    const outside = world(true);
    await outside.admission.admit(recordEvent({ via: { kind: "form", name: "Contact" } }) as never);
    expect(outside.untrusted()).toEqual([true]);
    expect(outside.origin?.eventStartedOutside).toHaveBeenCalledWith(
      COMPANY,
      expect.objectContaining({ id: "event-1" }),
    );

    const member = world(false);
    await member.admission.admit(recordEvent() as never);
    expect(member.untrusted()).toEqual([false]);
  });

  it("marks what the routine then writes as untrusted, so a date it sets starts no trusted agent step", async () => {
    const user = { via: null } as never;
    const untrusted = await runInCausation(routineTurnCausation({ surface: "routine", untrustedOrigin: true }), () =>
      recordCauseBy(user, { kind: "mutation" }),
    );
    const trusted = await runInCausation(routineTurnCausation({ surface: "routine" }), () =>
      recordCauseBy(user, { kind: "mutation" }),
    );

    expect(untrusted).toEqual({ kind: "mutation", routineDepth: 1, untrustedOrigin: true });
    expect(trusted).toEqual({ kind: "mutation", routineDepth: 1 });
    expect(routineTurnCausation({ surface: "chat", untrustedOrigin: true })).toBeNull();

    const write = {
      kind: "record.updated",
      subjectId: "record-1",
      via: null,
      causeId: null,
      payload: { cause: untrusted },
    };
    const source = new AutomationRunTriggerSource(
      { findRunUnscoped: vi.fn() } as never,
      { findUnscoped: vi.fn(), findLatestRecordWritesUnscoped: vi.fn() },
      { canAccessThread: vi.fn(), listLinks: vi.fn() },
    );
    expect(await source.eventStartedOutside(COMPANY, write)).toBe(true);
    expect(await source.eventStartedOutside(COMPANY, { ...write, payload: { cause: trusted } })).toBe(false);
  });
});
