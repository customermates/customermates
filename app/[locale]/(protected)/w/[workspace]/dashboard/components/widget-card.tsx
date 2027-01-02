"use client";

import type { RecordContributionGroup } from "@/features/records/record-contribution.schema";
import type { CalendarWidgetWindow } from "@/features/widget/record-calendar-widget.schema";
import type { WidgetGridStep } from "@/features/widget/widget-grid-steps";
import type { WidgetDto } from "@/features/widget/widget.schema";
import type { CalendarDaySelect } from "./calendar-widget-month";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { Pencil, Table2 } from "lucide-react";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { IconButton } from "@/components/ui/icon-button";
import { ITEM_REVEAL_CLASS, ITEM_REVEAL_GROUP_CLASS, ItemActions } from "@/components/ui/item-actions";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { useRootStore } from "@/core/stores/root-store.provider";
import { cn } from "@/core/utils/cn";
import {
  isRecordActivityWidget,
  isRecordCalendarWidget,
  isRecordMapWidget,
  isRecordWidget,
} from "@/features/widget/widget.schema";
import { readCalendarWidgetWindowAction } from "../actions";
import { RecordActivityWidgetCard } from "./record-activity-widget-card";
import { RecordCalendarWidgetCard } from "./record-calendar-widget-card";
import { recordPageHref } from "./widget-card-frame";
import { RecordMapWidgetCard } from "./record-map-widget-card";
import { RecordWidgetCard } from "./record-widget-card";
import { WIDGET_INTERACTIVE_ATTRIBUTE } from "./widget-interaction";
import { WidgetStepItems } from "./widget-step-items";

type Props = {
  widget: WidgetDto;
  onEdit: () => void;
  onInspect?: (group: RecordContributionGroup | null, label: string | null) => void;
  onInspectDay?: CalendarDaySelect;
  onStep: (step: WidgetGridStep) => void;
  readOnly?: boolean;
};

export async function readCalendarWindow(id: string, window: CalendarWidgetWindow) {
  const result = await readCalendarWidgetWindowAction(id, window);
  if (!result.ok) notifyIfWorkspaceChanged(result);
  if (!result.ok || !isRecordCalendarWidget(result.data) || !result.data.data)
    throw new Error("Calendar widget window unavailable");
  return { data: result.data.data, fields: result.data.fields };
}

export const WidgetCard = observer(({ widget, onEdit, onInspect, onInspectDay, onStep, readOnly = false }: Props) => {
  const t = useTranslations();
  const { recordWorkspaceStore } = useRootStore();
  const listLabels = (typeId: string) => recordWorkspaceStore.navigation?.types.find((type) => type.id === typeId);
  const card = isRecordActivityWidget(widget) ? (
    <RecordActivityWidgetCard widget={widget} />
  ) : isRecordCalendarWidget(widget) ? (
    <RecordCalendarWidgetCard
      calendarQuery={widget.calendarQuery}
      data={widget.data}
      displayOptions={widget.displayOptions}
      fields={widget.fields}
      listLabels={listLabels(widget.calendarQuery.source.typeId)}
      loadWindow={(window) => readCalendarWindow(widget.id, window)}
      name={widget.name}
      recordHref={recordPageHref}
      status={widget.status}
      onSelectDay={onInspectDay}
    />
  ) : isRecordMapWidget(widget) ? (
    <RecordMapWidgetCard
      openRecords
      data={widget.data}
      displayOptions={widget.displayOptions}
      fields={widget.fields}
      listLabels={listLabels(widget.mapQuery.source.typeId)}
      mapQuery={widget.mapQuery}
      name={widget.name}
      status={widget.status}
    />
  ) : isRecordWidget(widget) ? (
    <RecordWidgetCard {...widget} listLabels={listLabels(widget.measure.source.typeId)} onInspectGroup={onInspect} />
  ) : null;

  const menu = (
    <>
      {onInspect && (
        <DropdownMenuItem onSelect={() => onInspect(null, null)}>
          <Table2 aria-hidden className="size-4" />

          {t("RecordWidgets.viewData")}
        </DropdownMenuItem>
      )}

      {!readOnly && (
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil aria-hidden className="size-4" />

          {t("Dashboard.widgetEditor.editTitle", { name: widget.name })}
        </DropdownMenuItem>
      )}

      {!readOnly && <WidgetStepItems widgetId={widget.id} onStep={onStep} />}
    </>
  );
  return (
    <ItemActions label={t("RecordModel.moreActions", { name: widget.name })} menu={menu}>
      <div className={cn(ITEM_REVEAL_GROUP_CLASS, "relative h-full [&_[data-slot=card-header]]:pr-10")}>
        {onInspect && (
          <button
            aria-keyshortcuts="Shift+F10"
            aria-label={t("RecordWidgets.dataTitle", { name: widget.name })}
            className={cn(
              "pointer-events-none absolute inset-0 z-20 rounded-xl opacity-0 focus-visible:opacity-100",
              FOCUS_EDGE_CLASS,
            )}
            data-slot="widget-card-open"
            type="button"
            onClick={() => onInspect(null, null)}
          />
        )}

        {card}

        {!readOnly && (
          <div
            className="absolute top-2 right-2 z-30"
            data-slot="widget-card-edit"
            {...{ [WIDGET_INTERACTIVE_ATTRIBUTE]: "true" }}
          >
            <IconButton
              className={cn("size-7", ITEM_REVEAL_CLASS)}
              icon={Pencil}
              iconClassName="size-3.5"
              keyShortcuts="Shift+F10"
              label={t("Dashboard.widgetEditor.editTitle", { name: widget.name })}
              onClick={onEdit}
            />
          </div>
        )}
      </div>
    </ItemActions>
  );
});
