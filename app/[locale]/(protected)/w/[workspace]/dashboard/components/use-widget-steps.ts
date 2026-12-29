"use client";

import type { WidgetGridPlace, WidgetGridStep } from "@/features/widget/widget-grid-steps";
import type { WidgetDto } from "@/features/widget/widget.schema";
import type { RefObject } from "react";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { useRootStore } from "@/core/stores/root-store.provider";
import { isWidgetMove } from "@/features/widget/widget-grid-steps";

function revealWidget(host: HTMLElement | null, id: string) {
  requestAnimationFrame(() => {
    const card = host?.querySelector(`[data-focus-target="widget:${CSS.escape(id)}"]`);
    if (!card) return;
    void Promise.allSettled(card.getAnimations().map(({ finished }) => finished)).then(() =>
      card.scrollIntoView({ block: "nearest" }),
    );
  });
}

export function useWidgetSteps(host: RefObject<HTMLElement | null>) {
  const t = useTranslations();
  const { widgetsStore } = useRootStore();
  const { layoutsRestored } = widgetsStore;
  const [announced, setAnnounced] = useState({ text: "", layoutsRestored });

  const describe = useCallback(
    (name: string, step: WidgetGridStep, { column, columns, width, height, place, total }: WidgetGridPlace) => {
      if (!isWidgetMove(step)) return t("Dashboard.widgetGrid.size", { name, width, columns, height });
      if (width === columns) return t("DataView.sortMoved", { name, place, total });
      const group = t("Dashboard.widgetGrid.column", { column, columns });
      return t("DataView.sortMovedInGroup", { name, group, place, total });
    },
    [t],
  );

  const stepWidget = useCallback(
    ({ id, name }: WidgetDto, step: WidgetGridStep) => {
      const reached = widgetsStore.stepWidget(id, step);
      if (!reached) return;
      setAnnounced({ text: describe(name, step, reached), layoutsRestored: widgetsStore.layoutsRestored });
      revealWidget(host.current, id);
    },
    [describe, host, widgetsStore],
  );

  return { announcement: announced.layoutsRestored === layoutsRestored ? announced.text : "", stepWidget };
}
