"use client";

import type { Active, DndContextProps, Over } from "@dnd-kit/core";
import type { SortableData } from "@dnd-kit/sortable";

import { useRef } from "react";
import { useTranslations } from "next-intl";

type SortablePlace = { place: number; total: number; group?: string };

function placeInList(active: Active, over: Over): SortablePlace | null {
  const sortable = (over.data.current as SortableData | undefined)?.sortable;
  if (!sortable) return null;
  return {
    place: sortable.index + 1,
    total: sortable.items.length + (sortable.items.includes(active.id) ? 0 : 1),
  };
}

export function useSortableAnnouncements(
  nameOf: (id: string) => string | undefined,
  placeOf: (active: Active, over: Over) => SortablePlace | null = placeInList,
): DndContextProps["accessibility"] {
  const t = useTranslations();
  const moved = useRef(false);
  const name = (active: Active) => nameOf(String(active.id)) ?? "";

  return {
    screenReaderInstructions: { draggable: t("DataView.sortInstructions") },
    announcements: {
      onDragStart: ({ active }) => {
        moved.current = false;
        return t("DataView.sortPickedUp", { name: name(active) });
      },
      onDragOver: ({ active, over }) => {
        if (!over || (!moved.current && over.id === active.id)) return undefined;
        moved.current = true;
        const target = placeOf(active, over);
        if (!target) return undefined;
        const { group, place, total } = target;
        return group
          ? t("DataView.sortMovedInGroup", { name: name(active), group, place, total })
          : t("DataView.sortMoved", { name: name(active), place, total });
      },
      onDragEnd: ({ active, over }) =>
        over
          ? t("DataView.sortDropped", { name: name(active) })
          : t("DataView.sortCancelled", { name: name(active) }),
      onDragCancel: ({ active }) => t("DataView.sortCancelled", { name: name(active) }),
    },
  };
}
