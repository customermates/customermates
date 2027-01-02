import type { InteractorFailure } from "@/core/validation/validation.utils";
import type { TrashItem } from "./trash.repo";
import type { TrashKindHandler } from "./trash-kind-handler";
import type { TrashDeletionPreview } from "./trash.schema";

import { Prisma } from "@/generated/prisma";
import { TRASH_ITEM_ALIAS } from "./trash-item-alias";
import { compareRecordKey } from "@/features/records/record-json";
import { sha256Hex } from "@/core/utils/hmac";

export async function trashVisibility(handlers: TrashKindHandler[]): Promise<Prisma.Sql> {
  const predicates = await Promise.all(handlers.map((handler) => handler.visibility(TRASH_ITEM_ALIAS)));
  return predicates.length ? Prisma.sql`(${Prisma.join(predicates, " OR ")})` : Prisma.sql`FALSE`;
}

export function itemsByHandler(handlers: TrashKindHandler[], items: TrashItem[]) {
  return [...handlers]
    .sort((left, right) => left.restoreOrder - right.restoreOrder)
    .map((handler) => ({ handler, items: items.filter((item) => handler.kinds.includes(item.kind)) }))
    .filter((group) => group.items.length);
}

export async function trashDeletionRefusal(
  handlers: TrashKindHandler[],
  items: TrashItem[],
): Promise<InteractorFailure | null> {
  for (const group of itemsByHandler(handlers, items)) {
    const refusal = await group.handler.refusal?.(group.items);
    if (refusal) return refusal;
  }
  return null;
}

export async function trashDeletionPreview(
  handlers: TrashKindHandler[],
  items: TrashItem[],
): Promise<TrashDeletionPreview> {
  const removedRecords = new Map<string, { typeId: string; label: string; count: number }>();
  let removedLinks: number | null = 0;
  for (const group of itemsByHandler(handlers, items)) {
    const impact = await group.handler.impact(group.items);
    for (const entry of impact.removedRecords) {
      const existing = removedRecords.get(entry.typeId);
      removedRecords.set(entry.typeId, { ...entry, count: (existing?.count ?? 0) + entry.count });
    }
    removedLinks = removedLinks === null || impact.removedLinks === null ? null : removedLinks + impact.removedLinks;
  }
  const preview = {
    items: items.map((item) => ({ itemId: item.id, kind: item.kind, label: item.label, surfaceKey: item.surfaceKey })),
    removedRecords: [...removedRecords.values()].sort((left, right) => compareRecordKey(left.typeId, right.typeId)),
    removedLinks,
  };
  const impactHash = sha256Hex(
    JSON.stringify({
      items: items.map((item) => item.id).sort(),
      removedRecords: preview.removedRecords,
      removedLinks,
    }),
  );
  return { ...preview, impactHash };
}
