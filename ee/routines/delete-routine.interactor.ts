import type { Data, Validated } from "@/core/validation/validation.utils";
import type { EventService } from "@/features/event/event.service";
import type { TrashRepo } from "@/features/trash/trash.repo";

import { randomUUID } from "node:crypto";

import { Resource } from "@/generated/prisma";

import { z } from "zod";

import { DomainEvent } from "@/features/event/domain-events";
import { TenantInteractor } from "@/core/decorators/tenant-interactor.decorator";
import { Write } from "@/core/decorators/write.decorator";
import { AuthenticatedInteractor } from "@/core/base/authenticated-interactor";
import { failAuthorization, failConflict } from "@/core/validation/interactor-failure-server";
import { CustomErrorCode } from "@/core/validation/validation.types";
import type { DeleteRoutineRepo } from "./delete-routine.repo";

export const DeleteRoutineSchema = z.object({ id: z.uuid() });
export const DeleteRoutineResultSchema = z.object({ id: z.uuid(), trashBatchId: z.uuid() });

export type DeleteRoutineData = Data<typeof DeleteRoutineSchema>;
type DeleteRoutineResult = Data<typeof DeleteRoutineResultSchema>;

@TenantInteractor({ resource: Resource.routines, manage: "delete" })
export class DeleteRoutineInteractor extends AuthenticatedInteractor<DeleteRoutineData, DeleteRoutineResult> {
  constructor(
    private repo: DeleteRoutineRepo,
    private eventService: EventService,
    private trash: TrashRepo,
  ) {
    super();
  }

  @Write({ input: DeleteRoutineSchema, output: DeleteRoutineResultSchema })
  async invoke(data: DeleteRoutineData): Validated<DeleteRoutineResult> {
    if (!this.user.role?.isSystemRole || !(await this.repo.isActiveSystemAdministrator(this.user.id)))
      return failAuthorization(CustomErrorCode.routineAdminRequired);

    const deleted = await this.repo.trashRoutineUnlessRunningOrThrow(data.id, new Date());
    if (!deleted) return failConflict(CustomErrorCode.routineDeleteHasRunningRun, ["id"]);

    const trashBatchId = randomUUID();
    await this.trash.add([
      {
        id: randomUUID(),
        kind: "routine",
        targetId: deleted.id,
        typeId: null,
        ownerUserId: deleted.ownerUserId,
        label: deleted.name,
        deletedById: this.user.id,
        batchId: trashBatchId,
      },
    ]);

    await this.eventService.publish(DomainEvent.ROUTINE_DELETED, {
      entityId: deleted.id,
      payload: deleted,
    });

    return { ok: true as const, data: { id: data.id, trashBatchId } };
  }
}
