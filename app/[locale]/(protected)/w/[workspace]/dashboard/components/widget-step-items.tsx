"use client";

import type { WidgetGridStep } from "@/features/widget/widget-grid-steps";
import type { LucideIcon } from "lucide-react";

import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  FoldHorizontal,
  FoldVertical,
  UnfoldHorizontal,
  UnfoldVertical,
} from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useRootStore } from "@/core/stores/root-store.provider";
import { isWidgetMove } from "@/features/widget/widget-grid-steps";

const STEP_ICONS: Record<WidgetGridStep, LucideIcon> = {
  moveLeft: ArrowLeft,
  moveRight: ArrowRight,
  moveUp: ArrowUp,
  moveDown: ArrowDown,
  wider: UnfoldHorizontal,
  narrower: FoldHorizontal,
  taller: UnfoldVertical,
  shorter: FoldVertical,
};

type Props = {
  widgetId: string;
  onStep: (step: WidgetGridStep) => void;
};

export const WidgetStepItems = observer(function WidgetStepItems({ widgetId, onStep }: Props) {
  const t = useTranslations();
  const { widgetsStore } = useRootStore();
  const steps = widgetsStore.widgetSteps(widgetId);

  function label(step: WidgetGridStep): string {
    switch (step) {
      case "moveLeft":
        return t("Dashboard.widgetGrid.moveLeft");
      case "moveRight":
        return t("Dashboard.widgetGrid.moveRight");
      case "moveUp":
        return t("Dashboard.widgetGrid.moveUp");
      case "moveDown":
        return t("Dashboard.widgetGrid.moveDown");
      case "wider":
        return t("Dashboard.widgetGrid.wider");
      case "narrower":
        return t("Dashboard.widgetGrid.narrower");
      case "taller":
        return t("Dashboard.widgetGrid.taller");
      case "shorter":
        return t("Dashboard.widgetGrid.shorter");
    }
  }

  const items = (group: typeof steps) =>
    group.map(({ step, possible }) => {
      const Icon = STEP_ICONS[step];
      return (
        <DropdownMenuItem key={step} disabled={!possible} onSelect={() => onStep(step)}>
          <Icon aria-hidden className="size-4" />

          {label(step)}
        </DropdownMenuItem>
      );
    });

  return (
    <>
      <DropdownMenuSeparator />

      {items(steps.filter(({ step }) => isWidgetMove(step)))}

      <DropdownMenuSeparator />

      {items(steps.filter(({ step }) => !isWidgetMove(step)))}
    </>
  );
});
