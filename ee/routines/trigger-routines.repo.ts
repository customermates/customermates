import type { Filter } from "@/core/base/base-get.schema";

export type EventRoutineCandidate = {
  id: string;
  ownerUserId: string;
  triggerFilters: Filter[];
  updatedAt: Date;
};

export type AdmittedRoutineRun = {
  id: string;
  routineId: string;
  executedByUserId: string;
};

export abstract class TriggerRoutinesRepo {
  abstract findEventRoutinesUnscoped(companyId: string, event: string): Promise<EventRoutineCandidate[]>;
  abstract admitEventRoutineRunsUnscoped(args: {
    companyId: string;
    event: string;
    entityId: string | null;
    triggerPayload: unknown;
    untrustedOrigin: boolean;
    routines: { id: string; ownerUserId: string; updatedAt: Date }[];
    now: Date;
  }): Promise<AdmittedRoutineRun[]>;
}
