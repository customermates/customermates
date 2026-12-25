import type { GroupingResult } from "@/core/base/grouping/grouping.schema";
import type { RecordRow } from "@/features/records/record-presentation";

import deepEqual from "fast-deep-equal/es6";

import { sameGrouping } from "@/core/base/grouping/grouping.schema";

export type RowPlaces = { items: RecordRow[]; grouping?: GroupingResult };
type IsKept = (id: string) => boolean;

function keepOrder(shown: string[], read: string[], isKept: IsKept): string[] {
  const order = shown.filter((id) => read.includes(id) || isKept(id));
  read.forEach((id, index) => {
    if (!order.includes(id)) order.splice(order.indexOf(read[index - 1]) + 1, 0, id);
  });
  return order;
}

function keepGroups(shown: GroupingResult, read: GroupingResult, isKept: IsKept): GroupingResult {
  const before = new Map(shown.groups.map((group) => [group.key, group]));
  const after = new Map(read.groups.map((group) => [group.key, group]));
  const holdsKeptRow = (key: string) => before.get(key)?.itemIds.some(isKept) ?? false;
  const groups = keepOrder([...before.keys()], [...after.keys()], holdsKeptRow).flatMap((key) => {
    const group = after.get(key) ?? before.get(key);
    if (!group) return [];
    const places = before.get(key)?.itemIds ?? [];
    const belonging = (after.get(key)?.itemIds ?? []).filter((id) => !isKept(id) || places.includes(id));
    const itemIds = keepOrder(places, belonging, isKept);
    return [{ ...group, itemIds, count: Math.max(group.count, itemIds.length) }];
  });
  return { ...read, groups };
}

export function keepRowPlaces(shown: RowPlaces, read: RowPlaces, isKept: IsKept): RowPlaces {
  const rows = new Map([...shown.items, ...read.items].map((row) => [row.id, row]));
  const order = keepOrder(
    shown.items.map((row) => row.id),
    read.items.map((row) => row.id),
    isKept,
  );
  return {
    items: order.flatMap((id) => rows.get(id) ?? []),
    grouping:
      shown.grouping && read.grouping && sameGrouping(shown.grouping.grouping, read.grouping.grouping)
        ? keepGroups(shown.grouping, read.grouping, isKept)
        : read.grouping,
  };
}

export function sameRowPlaces(left: RowPlaces, right: RowPlaces): boolean {
  const places = ({ items, grouping }: RowPlaces) => [
    items.map((row) => row.id),
    grouping?.groups.map((group) => [group.key, group.itemIds]),
  ];
  return deepEqual(places(left), places(right));
}
