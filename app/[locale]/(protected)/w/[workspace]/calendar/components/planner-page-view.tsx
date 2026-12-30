"use client";

import { ConnectChannelButton } from "@/components/channels/connect-channel-menu";
import type { PlannerOptions } from "@/features/planner/get-planner-options.interactor";
import type { PlannerQuery, PlannerSource } from "@/features/planner/planner.schema";
import type { PlannerResult } from "@/features/planner/read-planner.interactor";
import type { PlannerEntry } from "@/features/planner/planner-entries";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { observer } from "mobx-react-lite";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { CalendarDate } from "@/features/record-calendar/calendar-date";
import { Alert } from "@/components/shared/alert";
import { AppLink } from "@/components/shared/app-link";
import { TopBarActionButtons } from "@/components/shared/top-bar-action-buttons";
import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DATA_VIEW_PAGE_CLASS_NAME } from "@/components/data-view/data-view-geometry";
import { DataViewSkeleton } from "@/components/data-view/data-view-skeleton";
import { FormAutocomplete } from "@/components/forms/form-autocomplete";
import { FormAutocompleteItem } from "@/components/forms/form-autocomplete-item";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ItemActions, ItemActionsTrigger } from "@/components/ui/item-actions";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Calendar, focusCalendarDay } from "@/components/ui/calendar";
import { lateFocus } from "@/components/ui/late-focus";
import { usableOverlayFocusTarget } from "@/components/ui/overlay-focus-target";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useOverlayFocusReturn } from "@/components/ui/use-overlay-focus-return";
import { PageState } from "@/components/page-state/page-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { RecordOperationProgress } from "@/components/records/record-operation-progress";
import { useRecordValueFormat } from "@/components/records/record-value";
import { recordDisplayName } from "@/features/records/record-display-name";
import { useRootStore } from "@/core/stores/root-store.provider";
import { reportApplicationError, runUserAction } from "@/core/errors/report-application-error";
import { encodeGetParams } from "@/core/utils/get-params";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { ViewMode } from "@/core/base/base-query-builder";
import { ALL_VIEW_KEY } from "@/core/data-view/data-view-keys";
import {
  browserTimeZone,
  currentTimeZoneName,
  sameTimeZone,
  timeZoneNames,
  timeZonePlace,
} from "@/core/utils/time-zone";
import { getProviderIcon } from "@/ee/messaging/provider-icon";
import { useClientReady } from "@/core/utils/use-client-ready";
import { useIsWiderThan } from "@/hooks/use-media-query";
import { IntlLink } from "@/i18n/navigation";
import { PLANNER_MODES, PLANNER_SOURCE_LIMIT } from "@/features/planner/planner.schema";
import { plannerEntries, plannerIsTruncated } from "@/features/planner/planner-entries";
import { showsInAllDayLane } from "@/features/planner/planner-week-layout";
import { calendarDateInstant, calendarDateOf, calendarDateParts } from "@/features/record-calendar/calendar-date";
import { calendarWindowRange, shiftCalendarAnchor } from "@/features/record-calendar/calendar-window";
import { zonedDate } from "@/features/record-calendar/zoned-time";
import { isCalendarDateField } from "@/features/record-calendar/record-calendar-query";
import { RecordCalendarView } from "../../records/[typeId]/components/record-calendar-view";
import { RecordExplorationStore } from "../../records/[typeId]/components/record-exploration.store";
import { calendarSwatchStyle } from "../../records/[typeId]/components/record-calendar-layout";
import { cn } from "@/core/utils/cn";
import {
  type PlannerEventMove,
  type PlannerEventTiming,
  type PlannerMoveQuestion,
  plannerCalendarAdapter,
  plannerEntryColors,
  plannerMoveQuestion,
} from "./planner-calendar-adapter";
import { moveMeetingAction } from "../schedule-actions";
import { type PlannerMoveDecision, PlannerMoveDialog } from "./planner-move-dialog";
import { BookingPanel } from "./booking/booking-panel";
import type { BookingPanelState } from "./booking/booking-panel-model";
import { PlannerSettingsStore } from "./planner-settings.store";
import { PlannerSourceModal } from "./planner-source-modal";
import { PlannerWeekSchedule } from "./planner-week-schedule";
import { PlannerTimeline } from "./planner-timeline";
import { PlannerEventModal } from "./planner-event-modal";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { PlannerSidePanel } from "./planner-side-panel";
import { PlannerSubscriptionsPanel } from "./planner-subscriptions-panel";

type PlannerPanel = "booking" | "sources" | "subscriptions";

const EMPTY_RESULT: PlannerResult = { sources: [], events: [], personalTruncated: false };
const UTC = "UTC";
const TIME_ZONE_FIELD_ID = "planner-time-zone";

function sourceHref(source: PlannerSource) {
  const params = encodeGetParams({
    filters: source.filters,
    viewMode: ViewMode.table,
    viewId: ALL_VIEW_KEY,
  });
  params.set("viewMode", ViewMode.table);
  return `/records/${source.typeId}?${params}`;
}

type PlannerPageViewProps = {
  options: PlannerOptions;
  booking: BookingPanelState;
  bookingRequested: boolean;
};

const PlannerPageViewContent = observer(function PlannerPageView({
  options,
  booking,
  bookingRequested,
}: PlannerPageViewProps) {
  const t = useTranslations();
  const locale = useLocale();
  const root = useRootStore();
  const format = useRecordValueFormat();
  const modeLabels = {
    month: t("DataView.calendar.modes.month"),
    week: t("DataView.calendar.modes.week"),
    quarter: t("Planner.modes.quarter"),
    timeline: t("Planner.modes.timeline"),
    agenda: t("DataView.calendar.modes.agenda"),
  };
  const wide = useIsWiderThan("sm");
  const clientReady = useClientReady();
  const [settings] = useState(() => {
    const timeZone = clientReady && !options.saved ? browserTimeZone() : options.config.timeZone;
    return new PlannerSettingsStore({ ...options.config, timeZone }, root.appMode !== "demo");
  });
  const config = settings.config;
  const timeZones = useMemo(() => timeZoneNames(config.timeZone), [config.timeZone]);
  const setConfig = settings.setConfig;
  const [anchor, setAnchor] = useState(() => zonedDate(new Date(), config.timeZone));
  const { data, refreshing, failed } = settings;
  const [sourceEditor, setSourceEditor] = useState<{ source: PlannerSource; creating: boolean } | null>(null);
  const headingId = useId();
  const [jumping, setJumping] = useState(false);
  const [panel, setPanel] = useState<PlannerPanel | null>(bookingRequested ? "booking" : null);
  useEffect(() => {
    if (bookingRequested) setPanel("booking");
  }, [bookingRequested]);
  const togglePanel = useCallback((next: PlannerPanel) => setPanel((open) => (open === next ? null : next)), []);
  const closePanel = useCallback(() => setPanel(null), []);
  const foreignTimeZone = clientReady && !sameTimeZone(config.timeZone, browserTimeZone());
  const changeTimeZone = () => {
    const focus = lateFocus();
    setPanel("sources");
    focus(() => document.getElementById(TIME_ZONE_FIELD_ID));
  };
  const [eventDetail, setEventDetail] = useState<PlannerEntry | null>(null);
  const [creating, setCreating] = useState<{
    date: CalendarDate;
    minutes: number | null;
    opener: HTMLElement | null;
    rect: DOMRect | null;
  } | null>(null);
  const creatingFocusReturn = useOverlayFocusReturn(creating !== null);
  const mode = wide ? config.mode : "agenda";
  const windowMode = mode === "quarter" || mode === "timeline" ? "quarter" : mode;
  const range = useMemo(() => calendarWindowRange(windowMode, anchor), [windowMode, anchor]);
  const calendarWindow = useMemo(() => ({ ...range, timeZone: config.timeZone }), [range, config.timeZone]);
  const fetchKey = JSON.stringify({
    config: {
      sources: config.sources.filter((source) => source.enabled).map(({ color: _color, ...source }) => source),
      calendarIds: config.calendarIds,
      timeZone: config.timeZone,
    },
    window: range,
  });
  const refresh = useCallback(() => settings.load(JSON.parse(fetchKey) as PlannerQuery), [settings, fetchKey]);
  useEffect(() => {
    void refresh().catch(reportApplicationError);
    return settings.cancel;
  }, [refresh, settings]);
  useEffect(() => {
    window.addEventListener("pagehide", settings.flush);
    return () => {
      window.removeEventListener("pagehide", settings.flush);
      settings.flush();
    };
  }, [settings]);
  useEffect(() => {
    if (!options.saved) {
      const timeZone = browserTimeZone();
      setConfig((current) => ({ ...current, timeZone }), { persist: false });
      setAnchor(zonedDate(new Date(), timeZone));
    }
  }, [options.saved, setConfig]);
  const result = data ?? EMPTY_RESULT;
  const name = useCallback(
    (item: PlannerEntry) =>
      recordDisplayName(
        item.title,
        item.record
          ? options.model.types.find((type) => type.id === item.record?.ref.typeId)?.label
          : t("Planner.event"),
        t,
      ),
    [options.model, t],
  );
  const shown = useMemo(
    () =>
      new Set([...config.sources.filter((source) => source.enabled).map((source) => source.id), ...config.calendarIds]),
    [config.sources, config.calendarIds],
  );
  const entries = useMemo(
    () => plannerEntries(result, config.timeZone).filter((item) => shown.has(item.sourceId)),
    [result, config.timeZone, shown],
  );
  const byId = new Map(entries.map((item) => [item.id, item]));
  const colors = useMemo(() => plannerEntryColors(config, result), [config, result]);
  const canMoveEvents = root.appMode === "cloud" && options.personalAvailable;
  const open = useCallback(
    (item: PlannerEntry, opener?: HTMLElement | null) => {
      const edit = { eventId: item.eventId ?? "", timeZone: config.timeZone, recurring: item.recurring === true };
      if (item.record) root.recordWorkspaceStore.open(item.record.ref, opener);
      else if (canMoveEvents && item.editable && item.eventId) root.scheduleMeetingModalStore.edit(edit, opener);
      else setEventDetail(item);
    },
    [root, canMoveEvents, config.timeZone],
  );
  const stores = useMemo(
    () =>
      new Map(
        result.sources.flatMap((source) => {
          if (source.status !== "ready") return [];
          const store = new RecordExplorationStore(root, source.presentation);
          store.setCalendarTimeZone(config.timeZone);
          return [[source.source.id, store] as const];
        }),
      ),
    [root, result, config.timeZone],
  );
  useEffect(
    () =>
      root.recordWorkspaceStore.subscribe(refresh, (replaced) => {
        for (const store of stores.values()) store.versionReplaced(replaced);
      }),
    [root, refresh, stores],
  );
  const creatableKey = config.sources
    .filter((source) => source.enabled && stores.get(source.id)?.canCreateCalendarRecord)
    .map((source) => source.id)
    .join(",");
  const createIn = useCallback(
    (sourceId: string, date: CalendarDate, minutes: number | null, opener?: HTMLElement | null) => {
      const store = stores.get(sourceId);
      if (store?.canCreateCalendarRecord) store.createCalendarRecord(date, minutes, opener);
    },
    [stores],
  );
  const canSchedule = root.appMode === "cloud" && options.personalAvailable && options.calendars.length > 0;
  const scheduleAt = useCallback(
    (date: CalendarDate, minutes: number | null, opener?: HTMLElement | null) => {
      root.scheduleMeetingModalStore.start({ date, minutes, timeZone: config.timeZone }, opener);
    },
    [root, config.timeZone],
  );
  const createAt = useCallback(
    (date: CalendarDate, minutes: number | null, opener?: HTMLElement | null, anchor?: DOMRect) => {
      const ids = creatableKey ? creatableKey.split(",") : [];
      if (ids.length === 0 && canSchedule) scheduleAt(date, minutes, opener);
      else if (ids.length === 1 && !canSchedule) createIn(ids[0], date, minutes, opener);
      else if (ids.length > 0)
        setCreating({ date, minutes, opener: opener ?? null, rect: anchor ?? opener?.getBoundingClientRect() ?? null });
    },
    [creatableKey, createIn, canSchedule, scheduleAt],
  );
  const creatable = Boolean(creatableKey) || canSchedule;
  const [moveQuestion, setMoveQuestion] = useState<{
    question: PlannerMoveQuestion;
    resolve: (decision: PlannerMoveDecision | null) => void;
  } | null>(null);
  const decideMove = useCallback(
    (decision: PlannerMoveDecision | null) => {
      moveQuestion?.resolve(decision);
      setMoveQuestion(null);
    },
    [moveQuestion],
  );
  const moveEvent = useCallback(
    async (move: PlannerEventMove) => {
      const item = entries.find((entry) => entry.id === move.entryId);
      const question = plannerMoveQuestion(item ?? {});
      const asked =
        question.scope || question.notify
          ? await new Promise<PlannerMoveDecision | null>((resolve) => setMoveQuestion({ question, resolve }))
          : { sendInvites: false };
      if (!asked) return { saved: false };
      const decision: PlannerMoveDecision = question.notify
        ? asked
        : { ...asked, sendInvites: item?.hasGuests === true };
      const outlookGuests = item?.hasGuests === true && item.provider?.toLowerCase() === "outlook";
      const description = outlookGuests
        ? t("Planner.eventMovedMicrosoft")
        : decision.sendInvites
          ? t("Planner.eventMovedNotified")
          : item?.hasGuests
            ? t("Planner.eventMovedQuiet")
            : undefined;

      async function send(timing: PlannerEventTiming, offerUndo: boolean): Promise<{ saved: boolean }> {
        const result = await moveMeetingAction({
          id: move.eventId,
          ...timing,
          sendInvites: decision.sendInvites,
          scope: decision.scope,
        });
        await refresh().catch(reportApplicationError);
        if (!result.ok) {
          if (!toastZodErrorTree(result.error)) toast.error(t("Planner.moveEventFailed"));
          return { saved: false };
        }
        if (!offerUndo) {
          toast.success(t("Planner.moveEventUndone"));
          return { saved: true };
        }
        toast.success(t("Planner.eventMoved"), {
          description,
          action: {
            label: t("Planner.undoMove"),
            onClick: () => runUserAction(() => send(move.previous, false)),
          },
        });
        return { saved: true };
      }
      return send(move.timing, true);
    },
    [entries, refresh, t],
  );
  const adapter = useMemo(
    () =>
      plannerCalendarAdapter({
        stores,
        colors,
        entries,
        anchor,
        mode: windowMode === "quarter" ? "month" : windowMode,
        window: calendarWindow,
        refreshing,
        refresh,
        navigate: setAnchor,
        create: creatable ? createAt : null,
        moveEvent: canMoveEvents ? moveEvent : null,
      }),
    [
      stores,
      colors,
      entries,
      anchor,
      windowMode,
      calendarWindow,
      refreshing,
      refresh,
      creatable,
      createAt,
      canMoveEvents,
      moveEvent,
    ],
  );
  const dateLabel = (date: string, full = false) =>
    format.date(
      calendarDateInstant(date),
      full ? { dateStyle: "medium", timeZone: UTC } : { month: "long", year: "numeric", timeZone: UTC },
    );
  const title =
    mode === "week"
      ? `${dateLabel(calendarWindow.from, true)} – ${dateLabel(calendarWindow.to, true)}`
      : windowMode === "quarter"
        ? t("Planner.quarterLabel", {
            number: Math.floor((calendarDateParts(anchor).month - 1) / 3) + 1,
            year: calendarDateParts(anchor).year,
          })
        : dateLabel(anchor);
  const setSource = (source: PlannerSource) => {
    setConfig((current) => ({
      ...current,
      sources: current.sources.some((item) => item.id === source.id)
        ? current.sources.map((item) => (item.id === source.id ? source : item))
        : [...current.sources, source],
    }));
    setSourceEditor(null);
  };
  const firstDateField = useMemo(
    () =>
      options.model.fields.find(
        (field) =>
          isCalendarDateField(field) && options.model.types.some((type) => type.id === field.typeId && !type.archived),
      ),
    [options.model],
  );
  const canAddSource = clientReady && config.sources.length < PLANNER_SOURCE_LIMIT && Boolean(firstDateField);
  const addSource = useCallback(() => {
    if (firstDateField) {
      setSourceEditor({
        creating: true,
        source: {
          id: crypto.randomUUID(),
          typeId: firstDateField.typeId,
          calendar: { dateFieldId: firstDateField.id },
          filters: [],
          enabled: true,
          color: "default",
        },
      });
    }
  }, [firstDateField]);
  const canManageSchema = root.recordWorkspaceStore.navigation?.canManageSchema ?? false;
  const noDateField = t.rich("Planner.noDateField", {
    dataModelLink: (chunks) =>
      canManageSchema ? (
        <AppLink inheritSize appearance="inline" href="/configure">
          {chunks}
        </AppLink>
      ) : (
        chunks
      ),
  });
  const sourceName = (source: PlannerSource) => {
    const type = options.model.types.find((type) => type.id === source.typeId);
    const field = options.model.fields.find((field) => field.id === source.calendar.dateFieldId);
    return type && field ? `${type.pluralLabel} · ${field.label}` : t("Planner.unavailableSource");
  };
  const timelineGroups = [
    ...config.sources
      .filter((source) => source.enabled)
      .map((source) => ({ id: source.id, label: sourceName(source), color: source.color })),
    ...options.calendars
      .filter((calendar) => config.calendarIds.includes(calendar.id))
      .map((calendar) => ({ id: calendar.id, label: calendar.name, color: "secondary" as const })),
  ];
  const anchorParts = calendarDateParts(anchor);
  const topBarActions = useMemo(
    () => (
      <TopBarActionButtons
        actions={[
          {
            id: "planner-sources",
            icon: SlidersHorizontal,
            label: t("Planner.sources"),
            pressed: panel === "sources",
            onClick: () => togglePanel("sources"),
          },
          {
            id: "planner-booking",
            icon: CalendarClock,
            label: t("Booking.panelTitle"),
            pressed: panel === "booking",
            onClick: () => togglePanel("booking"),
          },
          {
            id: "planner-sync",
            icon: Download,
            label: t("Planner.calendarSync"),
            disabled: !clientReady,
            pressed: panel === "subscriptions",
            onClick: () => togglePanel("subscriptions"),
          },
          {
            id: "planner-add",
            icon: Plus,
            label: t("Planner.addSource"),
            disabled: !canAddSource,
            onClick: addSource,
          },
        ]}
        main="planner-add"
      />
    ),
    [t, clientReady, canAddSource, addSource, panel, togglePanel],
  );
  useSetTopBarActions(topBarActions);
  const recordName = (row: { id: string }) => {
    const item = byId.get(row.id);
    return item ? name(item) : "";
  };
  const openRow = (row: { id: string }, opener?: HTMLElement | null) => {
    const item = byId.get(row.id);
    if (item) open(item, opener);
  };
  const empty = !config.sources.some((source) => source.enabled) && !config.calendarIds.length;
  return (
    <div className={cn(DATA_VIEW_PAGE_CLASS_NAME, "relative")} data-planner-page="">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <IconButton
            icon={ChevronLeft}
            label={t("Planner.previous")}
            onClick={() => setAnchor(shiftCalendarAnchor(windowMode, anchor, -1))}
          />

          <Button size="sm" variant="secondary" onClick={() => setAnchor(zonedDate(new Date(), config.timeZone))}>
            {t("Common.datePresets.today")}
          </Button>

          <IconButton
            icon={ChevronRight}
            label={t("Planner.next")}
            onClick={() => setAnchor(shiftCalendarAnchor(windowMode, anchor, 1))}
          />

          <Popover open={jumping} onOpenChange={setJumping}>
            <h2 aria-live="polite" className="min-w-0" id={headingId}>
              <PopoverTrigger asChild>
                <Button className="text-sm font-semibold" data-planner-jump="" size="sm" variant="ghost">
                  {title}
                </Button>
              </PopoverTrigger>
            </h2>

            <PopoverContent
              align="start"
              aria-label={t("Common.inputs.datePlaceholder")}
              className="w-auto p-0"
              onOpenAutoFocus={focusCalendarDay}
            >
              <Calendar
                ISOWeek
                defaultMonth={new Date(anchorParts.year, anchorParts.month - 1, 1)}
                mode="single"
                selected={new Date(anchorParts.year, anchorParts.month - 1, anchorParts.day)}
                onSelect={(date) => {
                  if (date) setAnchor(calendarDateOf(date.getFullYear(), date.getMonth() + 1, date.getDate()));
                  setJumping(false);
                }}
              />
            </PopoverContent>
          </Popover>

          {foreignTimeZone && (
            <Button
              className="font-normal text-muted-foreground"
              data-planner-time-zone=""
              size="sm"
              variant="ghost"
              onClick={changeTimeZone}
            >
              {t("Planner.zoneNote", { zone: timeZonePlace(config.timeZone, locale, calendarDateInstant(anchor)) })}
            </Button>
          )}

          {refreshing && <Spinner aria-label={t("Loading.text")} className="size-4" />}

          {wide && (
            <SegmentedControl
              className="ml-auto max-w-full overflow-x-auto"
              items={PLANNER_MODES.map((value) => ({
                value,
                label: modeLabels[value],
                controls: false as const,
              }))}
              label={t("DataView.calendar.mode")}
              value={config.mode}
              onValueChange={(mode) => setConfig((current) => ({ ...current, mode }))}
            />
          )}
        </div>

        {result.sources.some((source) => source.status === "unavailable") && (
          <Alert
            className="text-xs"
            description={t("Planner.sourceUnavailable")}
            layout="banner"
            role="status"
            variant="warning"
          />
        )}

        {plannerIsTruncated(result) && (
          <Alert
            className="text-xs"
            description={t("Planner.truncated")}
            layout="banner"
            role="status"
            variant="warning"
          />
        )}

        {[...stores].map(
          ([sourceId, store]) =>
            store.pendingBoardOperation && (
              <div key={sourceId} className="px-3 py-2">
                <RecordOperationProgress
                  operationId={store.pendingBoardOperation}
                  onCompleted={store.boardOperationCompleted}
                  onStopped={store.boardOperationStopped}
                />
              </div>
            ),
        )}

        {failed && !data ? (
          <PageState
            action={
              <Button variant="secondary" onClick={() => runUserAction(refresh)}>
                {t("ErrorCard.retry")}
              </Button>
            }
            state="error"
            title={t("ErrorCard.title")}
          />
        ) : empty ? (
          <PageState
            action={
              <Button disabled={!canAddSource} size="sm" variant="secondary" onClick={addSource}>
                {t("Planner.addSource")}
              </Button>
            }
            background={<DataViewSkeleton animated={false} spec={{ toolbar: false, view: "calendar" }} />}
            description={firstDateField ? t("Planner.emptyBody") : noDateField}
            icon={CalendarDays}
            state="empty"
            title={t("Planner.emptyTitle")}
          />
        ) : !data ? (
          <PageState
            background={<Skeleton className="h-full min-h-80" />}
            className="p-4"
            label={t("PageState.loading")}
            state="loading"
          />
        ) : mode === "timeline" || mode === "quarter" ? (
          <PlannerTimeline
            color={colors}
            entries={entries}
            groups={timelineGroups}
            name={name}
            refreshing={refreshing}
            scale={mode === "timeline" ? "day" : "week"}
            store={adapter}
            window={calendarWindow}
            onCreate={(sourceId, date, opener) => createIn(sourceId, date, null, opener)}
            onOpen={open}
          />
        ) : mode === "week" ? (
          <div className="flex min-h-0 flex-1 flex-col" data-planner-week="">
            <PlannerWeekSchedule
              allDay={
                <RecordCalendarView
                  headingId={headingId}
                  recordName={recordName}
                  store={{
                    ...adapter,
                    normalizedCalendarItems: () =>
                      adapter.normalizedCalendarItems?.().filter((item) => showsInAllDayLane(item.entry)) ?? [],
                  }}
                  onOpenRecord={openRow}
                />
              }
              color={colors}
              entries={entries}
              name={name}
              refreshing={refreshing}
              store={adapter}
              window={calendarWindow}
              onCreate={creatable ? createAt : undefined}
              onOpen={open}
            />
          </div>
        ) : (
          <RecordCalendarView headingId={headingId} recordName={recordName} store={adapter} onOpenRecord={openRow} />
        )}
      </div>

      {panel === "booking" && <BookingPanel state={booking} timeZone={config.timeZone} onClose={closePanel} />}

      {panel === "sources" && (
        <PlannerSidePanel
          bodyClassName="gap-4 px-6 py-4"
          data-planner-sources=""
          title={t("Planner.sources")}
          onClose={closePanel}
        >
          <div className="-mx-1.5 space-y-0.5">
            {config.sources.map((source) => {
              const menu = (
                <>
                  <DropdownMenuItem onSelect={() => setSourceEditor({ source, creating: false })}>
                    <Pencil aria-hidden className="size-4" />

                    {t("Planner.sourceSettings")}
                  </DropdownMenuItem>

                  <DropdownMenuItem asChild>
                    <IntlLink href={sourceHref(source)}>
                      <ArrowUpRight aria-hidden className="size-4" />

                      {t("RecordModel.openList")}
                    </IntlLink>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() =>
                      setConfig((current) => ({
                        ...current,
                        sources: current.sources.filter((item) => item.id !== source.id),
                      }))
                    }
                  >
                    <Trash2 aria-hidden className="size-4" />

                    {t("Planner.removeSource")}
                  </DropdownMenuItem>
                </>
              );
              return (
                <ItemActions
                  key={source.id}
                  label={t("Planner.sourceActions", { source: sourceName(source) })}
                  menu={menu}
                >
                  <div
                    className="flex min-w-0 items-center gap-2.5 rounded-md p-1.5 text-sm hover:bg-accent/50"
                    data-planner-source={source.id}
                  >
                    <Checkbox
                      checked={source.enabled}
                      id={`planner-source-${source.id}`}
                      onCheckedChange={(checked) =>
                        setConfig((current) => ({
                          ...current,
                          sources: current.sources.map((item) =>
                            item.id === source.id ? { ...item, enabled: checked === true } : item,
                          ),
                        }))
                      }
                    />

                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={calendarSwatchStyle(source.color)}
                    />

                    <Label
                      className="min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 leading-snug"
                      htmlFor={`planner-source-${source.id}`}
                    >
                      <span className="w-full truncate">{sourceName(source)}</span>

                      {source.filters.length > 0 && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {t("Planner.filterCount", { count: source.filters.length })}
                        </span>
                      )}
                    </Label>

                    <ItemActionsTrigger />
                  </div>
                </ItemActions>
              );
            })}
          </div>

          {config.sources.length === 0 && (
            <p className="text-sm text-muted-foreground">{firstDateField ? t("Planner.noSources") : noDateField}</p>
          )}

          <Button className="self-start" disabled={!canAddSource} size="sm" variant="secondary" onClick={addSource}>
            <Plus aria-hidden className="size-4" />

            {t("Planner.addSource")}
          </Button>

          {options.personalAvailable && (
            <section className="space-y-1.5 border-t pt-4">
              <h3 className="text-sm font-medium">{t("Planner.personalCalendars")}</h3>

              {options.calendars.length ? (
                options.calendars.map((calendar) => {
                  const ProviderIcon = getProviderIcon(calendar.provider);
                  return (
                    <div
                      key={calendar.id}
                      className="-mx-1.5 flex min-w-0 items-center gap-2.5 rounded-md p-1.5 text-sm hover:bg-accent/50"
                    >
                      <Checkbox
                        checked={config.calendarIds.includes(calendar.id)}
                        id={`planner-personal-${calendar.id}`}
                        onCheckedChange={(checked) =>
                          setConfig((current) => ({
                            ...current,
                            calendarIds: checked
                              ? [...new Set([...current.calendarIds, calendar.id])]
                              : current.calendarIds.filter((id) => id !== calendar.id),
                          }))
                        }
                      />

                      <ProviderIcon aria-hidden className="size-4 shrink-0" />

                      <Label
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                        htmlFor={`planner-personal-${calendar.id}`}
                      >
                        <span className="truncate">{calendar.name}</span>
                      </Label>
                    </div>
                  );
                })
              ) : (
                <ConnectChannelButton
                  channels={["google", "outlook"]}
                  id="planner-connect-calendar"
                  label={t("Planner.connectCalendar")}
                />
              )}
            </section>
          )}

          <FormAutocomplete
            id={TIME_ZONE_FIELD_ID}
            items={timeZones}
            label={t("Planner.timeZone")}
            renderValue={(items) => items.map((item) => item.data?.label ?? item.key).join("")}
            value={currentTimeZoneName(config.timeZone)}
            onValueChange={(value) => {
              if (typeof value === "string" && value) setConfig((current) => ({ ...current, timeZone: value }));
            }}
          >
            {(item) => <FormAutocompleteItem textValue={item.label}>{item.label}</FormAutocompleteItem>}
          </FormAutocomplete>
        </PlannerSidePanel>
      )}

      {sourceEditor && (
        <PlannerSourceModal
          creating={sourceEditor.creating}
          model={options.model}
          source={sourceEditor.source}
          onClose={() => setSourceEditor(null)}
          onSave={setSource}
        />
      )}

      {panel === "subscriptions" && (
        <PlannerSubscriptionsPanel
          config={config}
          personalAvailable={options.personalAvailable}
          truncated={plannerIsTruncated(result)}
          window={range}
          onClose={closePanel}
        />
      )}

      {creating && (
        <Popover open onOpenChange={(value) => !value && setCreating(null)}>
          <PopoverAnchor asChild>
            <div
              aria-hidden
              className="pointer-events-none fixed"
              style={{
                left: creating.rect?.left ?? 0,
                top: creating.rect?.top ?? 0,
                width: creating.rect?.width ?? 0,
                height: creating.rect?.height ?? 0,
              }}
            />
          </PopoverAnchor>

          <PopoverContent
            align="start"
            aria-label={t("DataView.calendar.createOn", { date: dateLabel(creating.date, true) })}
            className="w-72 p-0"
            data-planner-create=""
            onCloseAutoFocus={(event) => {
              if (!usableOverlayFocusTarget(document.activeElement)) creatingFocusReturn.onCloseAutoFocus(event);
            }}
          >
            <PopoverHeader className="px-3 pb-1 pt-3">
              <PopoverTitle>{t("DataView.calendar.createOn", { date: dateLabel(creating.date, true) })}</PopoverTitle>
            </PopoverHeader>

            <div className="flex flex-col gap-0.5 p-1.5">
              {canSchedule && (
                <Button
                  className="justify-start"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCreating(null);
                    scheduleAt(creating.date, creating.minutes, creating.opener);
                  }}
                >
                  <CalendarPlus aria-hidden className="size-4" />

                  <span className="truncate">{t("ScheduleMeeting.newMeeting")}</span>
                </Button>
              )}

              {config.sources
                .filter((source) => creatableKey.split(",").includes(source.id))
                .map((source) => (
                  <Button
                    key={source.id}
                    className="justify-start"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setCreating(null);
                      createIn(source.id, creating.date, creating.minutes, creating.opener);
                    }}
                  >
                    <span aria-hidden className="size-2 rounded-full" style={calendarSwatchStyle(source.color)} />

                    <span className="truncate">{sourceName(source)}</span>
                  </Button>
                ))}
            </div>
          </PopoverContent>
        </Popover>
      )}

      <PlannerMoveDialog question={moveQuestion?.question ?? null} onDecide={decideMove} />

      {eventDetail && (
        <PlannerEventModal
          event={eventDetail}
          name={name(eventDetail)}
          timeZone={config.timeZone}
          onClose={() => setEventDetail(null)}
        />
      )}
    </div>
  );
});

export const PlannerPageView = serverRenderedClient(PlannerPageViewContent);
