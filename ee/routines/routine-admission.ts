import type { EventLog } from "@/generated/prisma";
import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { EventAdmission } from "@/features/event/event-admission";
import { eventEnvelope } from "@/features/event/event-envelope";
import { RecordEventPayloadSchema } from "@/features/records/record-event.schema";
import type { RecordRecipientReader } from "@/features/records/record-recipient-reader";
import type { EventRoutineCandidate, TriggerRoutinesRepo } from "./trigger-routines.repo";

export type RoutineEventOrigin = {
  eventStartedOutside(companyId: string, event: EventLog): Promise<boolean>;
};

export class RoutineAdmission implements EventAdmission {
  constructor(
    private readonly routines: TriggerRoutinesRepo,
    private readonly background: BackgroundTaskService,
    private readonly reader: RecordRecipientReader,
    private readonly origin: RoutineEventOrigin | null = null,
  ) {}

  private async startedOutside(event: EventLog): Promise<boolean> {
    if (event.kind.startsWith("messaging.")) return true;
    return (await this.origin?.eventStartedOutside(event.companyId, event)) ?? false;
  }

  async admit(event: EventLog): Promise<void> {
    const subscribed = await this.routines.findEventRoutinesUnscoped(event.companyId, event.kind);
    if (!subscribed.length) return;
    if (event.subjectKind !== "record") {
      await this.start(event, eventEnvelope(event), subscribed);
      return;
    }
    const payload = RecordEventPayloadSchema.parse(event.payload);
    if (payload.cause.routineDepth !== undefined) return;
    const matches = await this.reader.findEventMatches(event, "routine");
    const byId = new Map(subscribed.map((routine) => [routine.id, routine]));
    for (const match of matches) {
      const routine = byId.get(match.subscriptionId);
      if (
        !routine ||
        routine.ownerUserId !== match.subscription.ownerUserId ||
        match.subscriptionRevision !== match.subscription.revision
      )
        continue;
      const envelope = await this.reader.readEvent({
        companyId: event.companyId,
        userId: routine.ownerUserId,
        eventId: event.id,
        subscriptionId: routine.id,
      });
      if (envelope) await this.start(event, envelope, [routine]);
    }
  }

  private async start(event: EventLog, triggerPayload: unknown, routines: EventRoutineCandidate[]): Promise<void> {
    const runs = await this.routines.admitEventRoutineRunsUnscoped({
      companyId: event.companyId,
      event: event.kind,
      entityId: event.subjectId,
      triggerPayload,
      untrustedOrigin: await this.startedOutside(event),
      routines: routines.map((routine) => ({
        id: routine.id,
        ownerUserId: routine.ownerUserId,
        updatedAt: routine.updatedAt,
      })),
      now: new Date(),
    });
    for (const run of runs) {
      await this.background.dispatch("run-routine", {
        routineRunId: run.id,
        companyId: event.companyId,
        ownerUserId: run.executedByUserId,
      });
    }
  }
}
