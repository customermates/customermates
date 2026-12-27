"use client";

import type { WidgetModalStore } from "./widget-modal.store";

import { useEffect, useRef } from "react";
import { RecordActivityWidgetEditor } from "./record-activity-widget-editor";

import { WidgetKind } from "@/generated/prisma";
import { ArrowLeft, ChevronsUpDownIcon, Trash2 } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { AppForm } from "@/components/forms/form-context";
import { UnsavedChangesBar } from "@/components/forms/unsaved-changes-bar";
import { FormLabel } from "@/components/forms/form-label";
import { FormInput } from "@/components/forms/form-input";
import { FormSwitch } from "@/components/forms/form-switch";
import { AppModal, AppModalTitle } from "@/components/modal/app-modal";
import type { AppModalActionProps } from "@/components/modal/app-modal-action";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { lateFocus } from "@/components/ui/late-focus";
import { Skeleton } from "@/components/ui/skeleton";
import { getChartColors, getChartTextColors } from "@/constants/chart-colors";
import { useRecordAiAction } from "@/app/components/agent-chat/record-ai-action";
import { ChartColor } from "@/features/widget/widget.schema";
import { DisplayType, widgetUsesGroupColors } from "@/features/widget/widget.schema";
import type { RecordModelView } from "@/features/records/record-model.schema";
import type { WidgetDisplayRequirement } from "@/features/widget/widget-display-rules";
import { widgetDisplayTypeIssue } from "@/features/widget/widget-display-rules";

import { runUserAction } from "@/core/errors/report-application-error";
import { isRecordCalendarWidgetForm, isRecordWidgetForm } from "./record-widget-form";
import { RecordCalendarWidgetEditor } from "./record-calendar-widget-editor";
import { RecordMapWidgetEditor } from "./record-map-widget-editor";
import { RecordWidgetEditor } from "./record-widget-editor";
import { WidgetDisplayTypePicker } from "./widget-display-type-picker";
import { WIDGET_EDITOR_GRID_CLASS } from "./widget-editor-layout";
import { WidgetStarterPicker } from "./widget-starter-picker";
import { cn } from "@/core/utils/cn";

type Props = {
  store: WidgetModalStore;
};

function WidgetModalSkeleton() {
  const t = useTranslations();

  return (
    <div className={cn(WIDGET_EDITOR_GRID_CLASS, "min-h-96")} role="status">
      <span className="sr-only">{t("Loading.text")}</span>

      <div className="space-y-4">
        <Skeleton className="h-9 w-full" />

        <Skeleton className="h-24 w-full" />

        <Skeleton className="h-24 w-full" />

        <Skeleton className="h-40 w-full" />
      </div>

      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export const WidgetModal = observer(({ store }: Props) => {
  const t = useTranslations();
  const { showTrashConfirmation } = useDeleteConfirmation();
  const { form, canManage, isDisabled, companyWideWidgets } = store;
  const saveWidget = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest("[data-widget-editor]")) active.blur();
    return store.onSubmit();
  };
  const askAction = useRecordAiAction({
    context: { reference: { kind: "widget", widgetId: form.id ?? "" }, label: form.name },
    active: store.isOpen && Boolean(form.id),
  });
  const chartColors = getChartColors();
  const isCreate = !form.id;
  const canDeleteWidget = !isCreate && canManage && Boolean(form.id);
  const isChooseStep = isCreate && store.creationStep === "choose";
  const dialogTitle = isChooseStep
    ? t("Dashboard.widgetEditor.kind.title")
    : isCreate
      ? t("Dashboard.widgetEditor.addTitle")
      : t("Dashboard.widgetEditor.editTitle", { name: form.name });
  const deleteAction: AppModalActionProps | null = canDeleteWidget
    ? {
        id: "delete-widget",
        label: t("Dashboard.widgetEditor.danger.deleteLabel", { name: form.name }),
        icon: Trash2,
        variant: "destructive",
        disabled: isDisabled,
        onClick: () =>
          showTrashConfirmation(
            () => store.delete(),
            form.name,
            undefined,
            () => store.rootStore.widgetsStore.refresh(),
          ),
      }
    : null;
  const backAction: AppModalActionProps | null =
    isCreate && store.creationStep === "configure"
      ? {
          id: "widget-kind-back",
          kind: "navigate",
          label: t("Dashboard.widgetEditor.kind.change"),
          icon: ArrowLeft,
          disabled: isDisabled,
          onClick: goBackToKindStep,
        }
      : null;
  const modalActions: AppModalActionProps[] = [
    ...(backAction ? [backAction] : []),
    ...(askAction ? [askAction] : []),
    ...(deleteAction ? [deleteAction] : []),
  ];

  const moveFocusOnceLoaded = useRef<ReturnType<typeof lateFocus> | null>(null);

  useEffect(() => {
    if (!store.isOpen || !store.isHydrating) return;
    moveFocusOnceLoaded.current = null;
    const frame = requestAnimationFrame(() => {
      moveFocusOnceLoaded.current = lateFocus();
    });
    return () => cancelAnimationFrame(frame);
  }, [store.isOpen, store.isHydrating]);

  useEffect(() => {
    if (!store.isOpen || store.isHydrating || isChooseStep || store.expandedSection === "config") return;
    let stopped = false;
    const moveFocus = moveFocusOnceLoaded.current ?? lateFocus();
    moveFocusOnceLoaded.current = null;
    moveFocus(
      () => {
        if (stopped) return null;
        const id = store.expandedSection === "display" ? "widget-config-appearance" : "widget-config-filters";
        const section = document.getElementById(id);
        section?.scrollIntoView({ block: "start" });
        return section?.querySelector<HTMLElement>("input, button, [tabindex='0']");
      },
      { preventScroll: true },
    );
    return () => {
      stopped = true;
    };
  }, [store, store.isOpen, store.isHydrating, store.expandedSection, isChooseStep]);

  function goBackToKindStep() {
    const selectedCard = isRecordWidgetForm(form)
      ? `widget-starter-${form.displayOptions.displayType}`
      : isRecordCalendarWidgetForm(form)
        ? `widget-kind-calendar-${form.calendarQuery.layout}`
        : `widget-kind-${form.kind}`;
    const moveFocus = lateFocus();
    store.setCreationStep("choose");
    moveFocus(() => document.getElementById(selectedCard));
  }
  function renderDataSettings() {
    const appearance = (model?: RecordModelView | null) => (
      <section
        aria-label={t("Dashboard.widgetEditor.tabs.appearance")}
        className="space-y-4"
        id="widget-config-appearance"
      >
        <h3 className="sr-only">{t("Dashboard.widgetEditor.tabs.appearance")}</h3>

        {renderAppearanceSettings(model)}
      </section>
    );
    const nameField = <FormInput required id="name" label={t("Common.inputs.name")} />;
    if (form.kind === WidgetKind.calendar) {
      return (
        <RecordCalendarWidgetEditor appearance={appearance} section="all" settingsHeader={nameField} store={store} />
      );
    }
    if (form.kind === WidgetKind.map)
      return <RecordMapWidgetEditor appearance={appearance} section="all" settingsHeader={nameField} store={store} />;

    return form.kind === WidgetKind.chart ? (
      <RecordWidgetEditor appearance={appearance} section="all" settingsHeader={nameField} store={store} />
    ) : (
      <RecordActivityWidgetEditor appearance={appearance()} section="all" settingsHeader={nameField} store={store} />
    );
  }

  function groupColorsApply() {
    if (form.kind !== WidgetKind.chart) return false;
    const displayType = form.displayOptions?.displayType ?? DisplayType.verticalBarChart;
    return (
      Boolean(form.measure.groupBy?.fieldId) &&
      !form.measure.groupBy?.dateInterval &&
      ![DisplayType.number, DisplayType.areaChart, DisplayType.rankedTable, DisplayType.radarChart].includes(
        displayType,
      )
    );
  }
  function renderColorPicker() {
    if (form.kind !== WidgetKind.chart) return null;
    const displayType = form.displayOptions?.displayType ?? DisplayType.verticalBarChart;
    const numberColor = displayType === DisplayType.number;
    const singleColor = [
      DisplayType.number,
      DisplayType.areaChart,
      DisplayType.radarChart,
      DisplayType.rankedTable,
    ].includes(displayType);
    if (groupColorsApply() && widgetUsesGroupColors(form.displayOptions)) return null;
    const colors = Object.entries(chartColors).filter(([key]) => !numberColor || key.endsWith("1"));

    return (
      <div className="space-y-1.5">
        <FormLabel htmlFor="displayOptions.barColors">{t("Dashboard.widgetEditor.appearance.colors")}</FormLabel>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={t("Dashboard.widgetEditor.appearance.colors")}
              className="w-full justify-between font-normal"
              disabled={isDisabled}
              id="displayOptions.barColors"
              type="button"
              variant="field"
            >
              <span className="flex flex-wrap items-center gap-1">
                {(singleColor
                  ? [form.displayOptions?.barColors?.[0] ?? ChartColor.primary1]
                  : (form.displayOptions?.barColors ?? [])
                ).map((key) => (
                  <span
                    key={key}
                    className="inline-flex size-4 rounded-full"
                    style={{
                      backgroundColor: chartColors[key],
                    }}
                  />
                ))}
              </span>

              <ChevronsUpDownIcon className="ml-2 size-4 opacity-50" />
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align="start"
            aria-labelledby="displayOptions.barColors"
            className="w-(--radix-dropdown-menu-trigger-width)"
          >
            {colors.map(([key, color], index) => {
              const firstColor = form.displayOptions?.barColors?.[0] ?? ChartColor.primary1;
              const selected = numberColor
                ? getChartTextColors()[firstColor] === getChartTextColors()[key as ChartColor]
                : singleColor
                  ? firstColor === (key as ChartColor)
                  : (form.displayOptions?.barColors ?? []).includes(key as ChartColor);
              const label = t("Dashboard.widgetEditor.appearance.colorOption", { number: index + 1 });
              return (
                <DropdownMenuCheckboxItem
                  key={key}
                  checked={selected}
                  disabled={isDisabled}
                  onCheckedChange={(checked) => {
                    if (singleColor) {
                      if (checked) store.onChange("displayOptions.barColors", [key as ChartColor]);
                      return;
                    }
                    const current = form.displayOptions?.barColors ?? [];
                    const next = checked
                      ? [...current, key as ChartColor]
                      : current.filter((colorKey) => colorKey !== (key as ChartColor));
                    if (next.length === 0) return;
                    store.onChange("displayOptions.barColors", next);
                  }}
                  onSelect={(event) => event.preventDefault()}
                >
                  <span className="inline-flex size-4 rounded-full" style={{ backgroundColor: color }} />

                  <span>{label}</span>
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  function renderChartAppearance(model?: RecordModelView | null) {
    if (form.kind !== WidgetKind.chart) return null;
    const measure = form.measure;
    const displayType = form.displayOptions?.displayType ?? DisplayType.verticalBarChart;
    const supportsAxes = ![
      DisplayType.doughnutChart,
      DisplayType.radarChart,
      DisplayType.number,
      DisplayType.rankedTable,
      DisplayType.funnelChart,
    ].includes(displayType);
    const unavailable: Partial<Record<DisplayType, WidgetDisplayRequirement>> = {};
    for (const type of Object.values(DisplayType)) {
      const requirement = widgetDisplayTypeIssue(type, measure, model);
      if (requirement) unavailable[type] = requirement;
    }

    return (
      <div className="flex min-w-0 flex-col gap-4">
        <WidgetDisplayTypePicker
          disabled={isDisabled}
          unavailable={unavailable}
          value={displayType}
          onValueChange={(next) => store.onChange("displayOptions.displayType", next)}
        />

        {groupColorsApply() && (
          <FormSwitch id="displayOptions.useGroupColors" label={t("Common.inputs.displayOptions.useGroupColors")} />
        )}

        {renderColorPicker()}

        {displayType === DisplayType.doughnutChart && (
          <FormSwitch id="displayOptions.showLegend" label={t("Common.inputs.displayOptions.showLegend")} />
        )}

        {displayType === DisplayType.areaChart && (
          <>
            <FormSwitch id="displayOptions.showWholePeriod" label={t("Common.inputs.displayOptions.showWholePeriod")} />

            <FormSwitch id="displayOptions.smoothLine" label={t("Common.inputs.displayOptions.smoothLine")} />
          </>
        )}

        {supportsAxes && (
          <>
            <FormSwitch id="displayOptions.reverseXAxis" label={t("Common.inputs.displayOptions.reverseXAxis")} />

            {displayType !== DisplayType.areaChart && (
              <FormSwitch id="displayOptions.reverseYAxis" label={t("Common.inputs.displayOptions.reverseYAxis")} />
            )}
          </>
        )}
      </div>
    );
  }

  function renderAppearanceSettings(model?: RecordModelView | null) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        {renderChartAppearance(model)}

        {(form.kind !== WidgetKind.chart || form.displayOptions?.displayType !== DisplayType.number) && (
          <FormSwitch
            id="displayOptions.showFilters"
            label={
              form.kind === WidgetKind.chart
                ? t("Dashboard.widgetEditor.appearance.showOverall")
                : form.kind === WidgetKind.activityTimeline
                  ? t("Dashboard.widgetEditor.appearance.showFilters")
                  : t("Dashboard.widgetEditor.appearance.showSourceAndFilters")
            }
          />
        )}

        <FormSwitch id="isTemplate" label={t("Dashboard.widgetEditor.sharing.template")} />
      </div>
    );
  }

  return (
    <AppModal
      titleInContent
      actions={modalActions}
      description={
        isCreate && store.creationStep === "choose"
          ? t("Dashboard.widgetEditor.steps.chooseDescription")
          : t("Dashboard.widgetEditor.steps.configureDescription")
      }
      size={isChooseStep ? "3xl" : "5xl"}
      store={store}
      title={dialogTitle}
    >
      <AppForm store={store} onSubmit={saveWidget}>
        <AppCard className="relative">
          <AppCardHeader>
            <AppModalTitle className="min-w-0 break-words text-base leading-6 font-semibold">
              {dialogTitle}
            </AppModalTitle>
          </AppCardHeader>

          <AppCardBody
            className={cn(
              "pb-[calc(1.5rem+var(--unsaved-changes-bar-space,var(--safe-bottom)))]",
              isChooseStep ? "md:flex-initial" : "md:min-h-96 [scrollbar-gutter:stable]",
            )}
          >
            {store.isHydrating ? (
              <WidgetModalSkeleton />
            ) : isChooseStep ? (
              <div className="mx-auto w-full max-w-3xl">
                <WidgetStarterPicker
                  availableKinds={store.availableKinds}
                  disabled={isDisabled}
                  templates={companyWideWidgets}
                  onSelectKind={(kind, choice) =>
                    store.startFromKind(kind, {
                      activityName: t("Dashboard.activityWidget.title"),
                      ...choice,
                    })
                  }
                  onSelectTemplate={(id) => runUserAction(() => store.loadTemplate(id))}
                />
              </div>
            ) : (
              renderDataSettings()
            )}
          </AppCardBody>

          {!isChooseStep && (
            <UnsavedChangesBar anchorScope="widget-modal" creating={isCreate} store={store} onSave={saveWidget} />
          )}
        </AppCard>
      </AppForm>
    </AppModal>
  );
});
