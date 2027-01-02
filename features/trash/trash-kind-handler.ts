import type { InteractorFailure } from "@/core/validation/validation.utils";
import type { Prisma } from "@/generated/prisma";
import type { TrashItem } from "./trash.repo";
import type { DroppedViewReferences, TrashKind, TrashRestoreBlocker } from "./trash.schema";

export type TrashKindRestore = {
  restoredItemIds: string[];
  blocked: TrashRestoreBlocker[];
  restoredRecords: number;
  droppedLinks: number;
  droppedViewReferences?: DroppedViewReferences[];
  operationId?: string;
};
export type TrashKindImpact = {
  removedRecords: Array<{ typeId: string; label: string; count: number }>;
  removedLinks: number | null;
};

export interface TrashKindHandler {
  readonly kinds: readonly TrashKind[];
  readonly restoreOrder: number;
  visibility(alias: Prisma.Sql): Promise<Prisma.Sql>;
  restore(items: TrashItem[]): Promise<TrashKindRestore>;
  restoreInBackground?(items: TrashItem[]): Promise<string>;
  impact(items: TrashItem[]): Promise<TrashKindImpact>;
  refusal?(items: TrashItem[]): Promise<InteractorFailure | null>;
  dependents?(items: TrashItem[]): Promise<string[]>;
  purge(items: TrashItem[], actorId: string | null, companyId: string): Promise<void>;
}
