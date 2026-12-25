import type { MovedToTrash } from "@/features/trash/moved-to-trash";
import type { RootStore } from "@/core/stores/root.store";
import type { RoutineRunPage } from "@/ee/routines/routine-history";
import type { RoutineSchedulePreset } from "@/ee/routines/routine-schedule-preset";
import type { RoutineDto, RoutineOwnerDto, RoutineRunDto, UpsertRoutineData } from "@/ee/routines/routine.schema";
import type { RecordModelView } from "@/features/records/record-model.schema";
import type { FormEvent } from "react";

import { Action, Resource, RoutineRunStatus, RoutineTriggerKind } from "@/generated/prisma";
import { action, computed, makeObservable, observable, runInAction, toJS } from "mobx";

import {
  deleteRoutineAction,
  getRoutineFilterFieldsAction,
  getRoutineRunsAction,
  pauseRoutineAction,
  runRoutineNowAction,
  upsertRoutineAction,
} from "../actions";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { hasWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { isRecordChangeEvent } from "@/ee/routines/routine-event-filter";
import { isRoutineTriggerEvent } from "@/ee/routines/routine-trigger-events";
import { DEFAULT_ROUTINE_TIMEZONE } from "@/ee/routines/routine-schedule";
import {
  DEFAULT_ROUTINE_SCHEDULE,
  cronForSchedule,
  localTimeZone,
  scheduleFromCron,
} from "@/ee/routines/routine-schedule-preset";
import { actionData } from "@/core/utils/action-data";
import { MINUTE_MS } from "@/core/utils/date";

export const ROUTINE_RUN_POLL_INTERVAL_MS = 2_000;
export const ROUTINE_RUN_POLL_GRACE_MS = 30_000;
export const ROUTINE_RUN_POLL_MAX_MS = 10 * MINUTE_MS;

type RoutineRunsRequestState = "idle" | "loading" | "ready" | "error";

type RoutineModalForm = UpsertRoutineData & {
  ownerUserId: string | null;
  owner: RoutineOwnerDto | null;
  schedulePreset: RoutineSchedulePreset;
  scheduleHour: string;
  scheduleMinute: string;
  scheduleWeekday: string;
  scheduleDayOfMonth: string;
};

const EMPTY_ROUTINE_FORM: RoutineModalForm = {
  id: undefined,
  ownerUserId: null,
  owner: null,
  name: "",
  prompt: "",
  enabled: true,
  triggerKind: RoutineTriggerKind.schedule,
  timezone: DEFAULT_ROUTINE_TIMEZONE,
  triggerEvents: [],
  recordTrigger: null,
  recordSources: null,
  expectedSchemaRevision: undefined,
  debounceSeconds: undefined,
  schedulePreset: DEFAULT_ROUTINE_SCHEDULE.preset,
  scheduleHour: String(DEFAULT_ROUTINE_SCHEDULE.hour),
  scheduleMinute: String(DEFAULT_ROUTINE_SCHEDULE.minute),
  scheduleWeekday: String(DEFAULT_ROUTINE_SCHEDULE.weekday),
  scheduleDayOfMonth: String(DEFAULT_ROUTINE_SCHEDULE.dayOfMonth),
  cronExpression: DEFAULT_ROUTINE_SCHEDULE.expression,
};

function routineFormFor(routine: RoutineDto): RoutineModalForm {
  const schedule = scheduleFromCron(routine.cronExpression);

  return {
    id: routine.id,
    ownerUserId: routine.ownerUserId,
    owner: routine.owner,
    name: routine.name,
    prompt: routine.prompt,
    enabled: routine.enabled,
    triggerKind: routine.triggerKind,
    timezone: routine.timezone ?? DEFAULT_ROUTINE_TIMEZONE,
    triggerEvents: routine.triggerEvents.filter(isRoutineTriggerEvent),
    recordTrigger: routine.recordTrigger ?? null,
    recordSources: routine.recordSources ?? null,
    schedulePreset: schedule.preset,
    scheduleHour: String(schedule.hour),
    scheduleMinute: String(schedule.minute),
    scheduleWeekday: String(schedule.weekday),
    scheduleDayOfMonth: String(schedule.dayOfMonth),
    cronExpression: schedule.expression,
  };
}

export type RoutineCanvasStep = "trigger" | "agent";

export type RoutineReplacement = {
  replace: () => Promise<void>;
  reopen: () => void;
};

export class RoutineModalStore extends BaseModalStore<RoutineModalForm> {
  activeTab: "details" | "runs" = "details";
  selectedStep: RoutineCanvasStep | null = null;
  lastRunAt: Date | null = null;
  runs: RoutineRunDto[] = [];
  openRunId: string | null = null;
  disabledReason: string | null = null;
  runsNextCursor: string | null = null;
  runsRequestState: RoutineRunsRequestState = "idle";
  isLoadingMoreRuns = false;
  isStartingRun = false;
  recordModel: RecordModelView | null = null;
  onSwitchToEvent: ((seed: { name: string; prompt: string }) => void) | null = null;
  replacesEventVersion: RoutineReplacement | null = null;
  private filterFieldsLoadPromise: Promise<void> | null = null;
  private runsSessionGeneration = 0;
  private runsRoutineId: string | null = null;
  private firstPageRequest: {
    key: string;
    promise: Promise<RoutineRunPage>;
  } | null = null;
  private loadedAdditionalRunPages = false;
  private runsPollTimer: ReturnType<typeof setTimeout> | null = null;
  private runsPollDeadline = 0;
  private runsPollGraceDeadline = 0;
  private runsPollFailureNotified = false;
  private runsPollGeneration = 0;
  private runsPollingActive = false;

  constructor(rootStore: RootStore) {
    super(rootStore, EMPTY_ROUTINE_FORM, Resource.routines);

    makeObservable(this, {
      activeTab: observable,
      selectedStep: observable,
      lastRunAt: observable.ref,
      runs: observable,
      openRunId: observable,
      disabledReason: observable,
      runsNextCursor: observable,
      runsRequestState: observable,
      isLoadingMoreRuns: observable,
      isStartingRun: observable,
      recordModel: observable.ref,
      onSwitchToEvent: observable.ref,
      replacesEventVersion: observable.ref,

      openedRun: computed,
      latestRunAt: computed,
      usesRecordTrigger: computed,
      watchesRecordChanges: computed,
      hasActiveRuns: computed,
      isOwner: computed,
      hasAvailableOwner: computed,
      isAdmin: computed,
      canAdministerOtherRoutine: computed,

      delete: action,
      deleteById: action,
      onSubmit: action,
      loadFilterFields: action,
      useSchedulePreset: action,
      openForCreate: action,
      openForEdit: action,
      setActiveTab: action,
      selectStep: action,
      duplicate: action,
      openRun: action,
      closeRun: action,
      loadRuns: action,
      retryLoadRuns: action,
      loadMoreRuns: action,
      runNow: action,
      pause: action,
      setEventHandoff: action,
      switchStart: action,
    });
  }

  setEventHandoff = (handoff: ((seed: { name: string; prompt: string }) => void) | null) => {
    this.onSwitchToEvent = handoff;
  };

  switchStart = (start: "event" | "schedule") => {
    if (start === "schedule") {
      this.onChange("triggerKind", RoutineTriggerKind.schedule);
      return;
    }
    const replacing = this.replacesEventVersion;
    if (!this.form.id && replacing) {
      this.replacesEventVersion = null;
      this.close();
      replacing.reopen();
      return;
    }
    const handoff = this.onSwitchToEvent;
    if (!this.form.id && handoff) {
      const seed = { name: this.form.name ?? "", prompt: this.form.prompt ?? "" };
      this.close();
      handoff(seed);
      return;
    }
    this.onChange("triggerKind", RoutineTriggerKind.event);
  };

  protected override afterChange(id: string, _value: unknown, previousValue: unknown): void {
    if (id === "recordTrigger.query.typeId" && this.form.recordTrigger && _value !== previousValue) {
      this.form.recordTrigger = {
        query: { typeId: String(_value), filters: [], relationships: [] },
        changedFieldIds: [],
      };
      return;
    }
    if (id !== "triggerEvents") return;

    if (!this.watchesRecordChanges) {
      if (this.form.recordTrigger) this.form.recordTrigger.changedFieldIds = [];
      if (this.form.recordSources)
        this.form.recordSources = this.form.recordSources.map((source) => ({ ...source, changedFieldIds: [] }));
    }
    if (this.usesRecordTrigger && !this.form.recordTrigger && !this.form.recordSources?.length) {
      const type = this.recordModel?.types.find((type) => !type.archived);
      if (type)
        this.form.recordTrigger = { query: { typeId: type.id, filters: [], relationships: [] }, changedFieldIds: [] };
    } else if (!this.usesRecordTrigger) {
      this.form.recordTrigger = null;
      this.form.recordSources = null;
    }
  }

  get usesRecordTrigger(): boolean {
    return (this.form?.triggerEvents ?? []).some((event) => event.startsWith("record."));
  }

  get watchesRecordChanges(): boolean {
    return (this.form?.triggerEvents ?? []).some(isRecordChangeEvent);
  }

  get latestRunAt(): Date | null {
    const newest = this.runs[0]?.createdAt ?? null;
    if (!newest) return this.lastRunAt;
    if (!this.lastRunAt) return newest;
    return newest > this.lastRunAt ? newest : this.lastRunAt;
  }

  get openedRun(): RoutineRunDto | null {
    return this.runs.find((run) => run.id === this.openRunId) ?? null;
  }

  get hasActiveRuns(): boolean {
    return this.runs.some((run) => run.status === RoutineRunStatus.queued || run.status === RoutineRunStatus.running);
  }

  get isOwner(): boolean {
    if (!this.form.id) return true;

    return Boolean(this.form.ownerUserId && this.form.ownerUserId === this.rootStore.userStore.user?.id);
  }

  get hasAvailableOwner(): boolean {
    return this.form.owner?.status === "active";
  }

  get isAdmin(): boolean {
    return Boolean(this.rootStore.userStore.user?.role?.isSystemRole);
  }

  get canAdministerOtherRoutine(): boolean {
    return Boolean(this.form.id && this.isAdmin && !this.isOwner);
  }

  get canManage(): boolean {
    return this.isOwner && super.canManage;
  }

  get isReadOnly(): boolean {
    return !this.canManage;
  }

  canOpenRun = (run: RoutineRunDto): boolean => run.executedByUserId === this.rootStore.userStore.user?.id;

  isRunSelectionBlockedByActiveChat = (run: RoutineRunDto): boolean => {
    const chatStore = this.rootStore.routineRunChatStore;
    return chatStore.isWorking && chatStore.conversationId !== run.conversationId;
  };

  protected override prepareToClose(): boolean {
    this.beginRunsSession(null);
    return true;
  }

  private beginRunsSession(routineId: string | null): number {
    this.stopRunsPolling();
    this.runsSessionGeneration += 1;
    this.runsRoutineId = routineId;
    this.firstPageRequest = null;
    this.loadedAdditionalRunPages = false;
    this.runs = [];
    this.runsNextCursor = null;
    this.runsRequestState = "idle";
    this.isLoadingMoreRuns = false;
    this.isStartingRun = false;
    this.runsPollFailureNotified = false;
    this.openRunId = null;
    this.rootStore.routineRunChatStore.newConversation();

    return this.runsSessionGeneration;
  }

  private ownsRunsSession(generation: number, routineId: string): boolean {
    return generation === this.runsSessionGeneration && routineId === this.runsRoutineId;
  }

  openForCreate = async (seed?: {
    name?: string;
    prompt?: string;
    cron?: string;
    replacesEventVersion?: RoutineReplacement;
  }) => {
    const generation = this.beginRunsSession(null);
    await this.loadFilterFields();
    if (generation !== this.runsSessionGeneration) return;

    const schedule = seed?.cron ? scheduleFromCron(seed.cron) : null;

    runInAction(() => {
      this.replacesEventVersion = seed?.replacesEventVersion ?? null;
      this.activeTab = "details";
      this.selectedStep = null;
      this.lastRunAt = null;
      this.disabledReason = null;
      this.openWith({
        ...EMPTY_ROUTINE_FORM,
        timezone: localTimeZone(),
        ...(seed?.name ? { name: seed.name } : {}),
        ...(seed?.prompt ? { prompt: seed.prompt } : {}),
        ...(schedule
          ? {
              schedulePreset: schedule.preset,
              scheduleHour: String(schedule.hour),
              scheduleMinute: String(schedule.minute),
              scheduleWeekday: String(schedule.weekday),
              scheduleDayOfMonth: String(schedule.dayOfMonth),
              cronExpression: schedule.expression,
            }
          : {}),
      });
    });
  };

  openForEdit = async (routine: RoutineDto) => {
    const generation = this.beginRunsSession(routine.id);
    await this.loadFilterFields();
    if (!this.ownsRunsSession(generation, routine.id)) return;

    runInAction(() => {
      this.replacesEventVersion = null;
      this.activeTab = "runs";
      this.selectedStep = null;
      this.lastRunAt = routine.lastRunAt;
      this.disabledReason = routine.enabled ? null : routine.disabledReason;
      this.openWith(routineFormFor(routine));
    });
    void this.loadRuns(routine.id);
  };

  selectStep = (step: RoutineCanvasStep | null) => {
    this.selectedStep = step;
    if (step) this.openRunId = null;
  };

  duplicate = (name: string) => {
    if (!this.form.id || !this.allows(Action.create)) return;
    const copy = toJS(this.form);
    this.beginRunsSession(null);
    this.activeTab = "details";
    this.selectedStep = null;
    this.lastRunAt = null;
    this.disabledReason = null;
    this.openWith({ ...copy, id: undefined, ownerUserId: null, owner: null, name });
  };

  setActiveTab = (tab: "details" | "runs") => {
    this.activeTab = tab;
    if (tab === "runs" && this.form.id && this.runsRequestState === "idle") void this.loadRuns(this.form.id);
  };

  openRun = async (run: RoutineRunDto) => {
    if ((run.conversationId && !this.canOpenRun(run)) || this.isRunSelectionBlockedByActiveChat(run)) return;

    const routineId = this.form.id;
    const generation = this.runsSessionGeneration;
    if (!routineId || !this.ownsRunsSession(generation, routineId)) return;

    runInAction(() => {
      this.activeTab = "runs";
      this.selectedStep = null;
      this.openRunId = run.id;
    });
    this.focusAfterRender("routine-run-detail-heading");

    if (!run.conversationId) this.rootStore.routineRunChatStore.newConversation();
    if (!run.conversationId) await this.refreshRun(routineId, run.id, generation);
    if (!this.ownsRunsSession(generation, routineId) || this.openRunId !== run.id) return;

    const current = this.openedRun;
    if (current?.conversationId && this.canOpenRun(current))
      await this.rootStore.routineRunChatStore.selectConversationForEmbeddedViewer(current.conversationId);
  };

  private refreshRun = async (routineId: string, runId: string, generation: number): Promise<void> => {
    try {
      const page = await this.requestFirstRunPage(routineId, generation);
      if (!this.ownsRunsSession(generation, routineId) || this.openRunId !== runId) return;

      runInAction(() => {
        this.mergeFreshRunPage(page);
        this.runsRequestState = "ready";
      });
      this.runsPollFailureNotified = false;
    } catch (error) {
      if (!this.ownsRunsSession(generation, routineId)) return;
      if (this.runsPollingActive) this.reportRunsBackgroundError(error);
      else reportApplicationError(error);
    }
  };

  closeRun = () => {
    const runId = this.openRunId;
    this.openRunId = null;
    if (runId) this.focusAfterRender(`routine-run-${runId}`, "routine-runs-heading", "routine-tab-runs");
  };

  private focusAfterRender(...ids: string[]): void {
    if (typeof document === "undefined") return;

    const focus = () => {
      for (const id of ids) {
        const target = document.getElementById(id);
        if (!target) continue;
        target.focus({ preventScroll: true });
        return;
      }
    };

    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(focus));
    else queueMicrotask(focus);
  }

  private requestFirstRunPage = async (routineId: string, generation: number): Promise<RoutineRunPage> => {
    const key = `${generation}:${routineId}`;
    if (this.firstPageRequest?.key === key) return this.firstPageRequest.promise;

    const promise = actionData(getRoutineRunsAction({ id: routineId }));
    this.firstPageRequest = { key, promise };

    try {
      return await promise;
    } finally {
      if (this.firstPageRequest?.promise === promise) this.firstPageRequest = null;
    }
  };

  private normalizedRunCursor(cursor: unknown, previous?: string): string | null {
    return typeof cursor === "string" && cursor.length > 0 && cursor.length <= 500 && cursor !== previous
      ? cursor
      : null;
  }

  private deduplicatedRuns(runs: readonly RoutineRunDto[]): RoutineRunDto[] {
    const byId = new Map<string, RoutineRunDto>();
    for (const run of runs) if (!byId.has(run.id)) byId.set(run.id, run);

    return [...byId.values()];
  }

  private mergeFreshRunPage(page: RoutineRunPage): void {
    this.runs = this.deduplicatedRuns([...page.runs, ...this.runs]);
    if (!this.loadedAdditionalRunPages) this.runsNextCursor = this.normalizedRunCursor(page.nextCursor);
  }

  private replaceRunPage(page: RoutineRunPage): void {
    this.runs = this.deduplicatedRuns(page.runs);
    this.runsNextCursor = this.normalizedRunCursor(page.nextCursor);
    this.loadedAdditionalRunPages = false;
  }

  private openRunConversationAfterRefresh(previousConversationId: string | null): void {
    const run = this.openedRun;
    if (!run?.conversationId || run.conversationId === previousConversationId || !this.canOpenRun(run)) return;
    void this.rootStore.routineRunChatStore.selectConversationForEmbeddedViewer(run.conversationId);
  }

  loadRuns = async (routineId: string, force = false) => {
    const generation = this.runsSessionGeneration;
    if (!this.ownsRunsSession(generation, routineId)) return;
    if (!force && (this.runsRequestState === "loading" || this.runsRequestState === "ready")) return;

    runInAction(() => {
      this.runsRequestState = "loading";
    });

    try {
      const page = await this.requestFirstRunPage(routineId, generation);
      if (!this.ownsRunsSession(generation, routineId)) return;

      runInAction(() => {
        this.replaceRunPage(page);
        this.runsRequestState = "ready";
      });
      this.runsPollFailureNotified = false;
      if (this.hasActiveRuns) this.startRunsPolling(routineId);
    } catch (error) {
      if (!this.ownsRunsSession(generation, routineId)) return;
      runInAction(() => {
        this.runsRequestState = "error";
      });
      reportApplicationError(error);
    }
  };

  retryLoadRuns = async (): Promise<void> => {
    const routineId = this.form.id;
    if (!routineId) return;
    await this.loadRuns(routineId, true);
  };

  loadMoreRuns = async () => {
    const routineId = this.form?.id;
    if (!routineId || !this.runsNextCursor || this.isLoadingMoreRuns) return;

    const generation = this.runsSessionGeneration;
    const cursor = this.runsNextCursor;
    if (!this.ownsRunsSession(generation, routineId)) return;

    this.isLoadingMoreRuns = true;

    try {
      const page = await actionData(
        getRoutineRunsAction({
          id: routineId,
          cursor,
        }),
      );
      if (!this.ownsRunsSession(generation, routineId) || this.runsNextCursor !== cursor) return;

      runInAction(() => {
        this.runs = this.deduplicatedRuns([...this.runs, ...page.runs]);
        this.runsNextCursor = this.normalizedRunCursor(page.nextCursor, cursor);
        this.loadedAdditionalRunPages = true;
      });
    } catch (error) {
      if (!this.ownsRunsSession(generation, routineId)) return;
      reportApplicationError(error);
    } finally {
      if (this.ownsRunsSession(generation, routineId)) {
        runInAction(() => {
          this.isLoadingMoreRuns = false;
        });
      }
    }
  };

  private startRunsPolling(routineId: string, graceMs = 0): void {
    const generation = this.runsSessionGeneration;
    if (!this.ownsRunsSession(generation, routineId) || !this.isOpen) return;

    this.stopRunsPolling();
    const pollGeneration = ++this.runsPollGeneration;
    const now = Date.now();
    this.runsPollingActive = true;
    this.runsPollFailureNotified = false;
    this.runsPollDeadline = now + ROUTINE_RUN_POLL_MAX_MS;
    this.runsPollGraceDeadline = now + graceMs;
    this.scheduleNextRunsPoll(routineId, generation, pollGeneration);
  }

  private stopRunsPolling(): void {
    this.runsPollingActive = false;
    this.runsPollGeneration += 1;
    if (!this.runsPollTimer) return;
    clearTimeout(this.runsPollTimer);
    this.runsPollTimer = null;
  }

  private ownsRunsPoll(routineId: string, generation: number, pollGeneration: number): boolean {
    return (
      this.runsPollingActive &&
      this.isOpen &&
      pollGeneration === this.runsPollGeneration &&
      this.ownsRunsSession(generation, routineId)
    );
  }

  private scheduleNextRunsPoll(routineId: string, generation: number, pollGeneration: number): void {
    if (!this.ownsRunsPoll(routineId, generation, pollGeneration)) return;

    const now = Date.now();
    if (
      hasWorkspaceChanged() ||
      now >= this.runsPollDeadline ||
      (!this.hasActiveRuns && now >= this.runsPollGraceDeadline)
    ) {
      this.stopRunsPolling();
      return;
    }

    this.runsPollTimer = setTimeout(
      () => void this.runRunsPoll(routineId, generation, pollGeneration),
      ROUTINE_RUN_POLL_INTERVAL_MS,
    );
  }

  private runRunsPoll = async (routineId: string, generation: number, pollGeneration: number): Promise<void> => {
    if (!this.ownsRunsPoll(routineId, generation, pollGeneration)) return;
    this.runsPollTimer = null;
    const previousConversationId = this.openedRun?.conversationId ?? null;

    try {
      const page = await this.requestFirstRunPage(routineId, generation);
      if (!this.ownsRunsPoll(routineId, generation, pollGeneration)) return;

      runInAction(() => {
        this.mergeFreshRunPage(page);
        this.runsRequestState = "ready";
      });
      this.runsPollFailureNotified = false;
      this.openRunConversationAfterRefresh(previousConversationId);
    } catch (error) {
      if (!this.ownsRunsPoll(routineId, generation, pollGeneration)) return;
      this.reportRunsBackgroundError(error);
    } finally {
      this.scheduleNextRunsPoll(routineId, generation, pollGeneration);
    }
  };

  runNow = async () => {
    const routineId = this.form.id;
    const generation = this.runsSessionGeneration;
    if (
      !routineId ||
      !this.ownsRunsSession(generation, routineId) ||
      this.isStartingRun ||
      !this.canManage ||
      !this.form.enabled ||
      this.form.triggerKind !== RoutineTriggerKind.schedule ||
      this.hasUnsavedChanges
    )
      return;

    this.isStartingRun = true;

    try {
      const res = await runRoutineNowAction({ id: routineId });
      if (!this.ownsRunsSession(generation, routineId)) return;
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return;
      }

      runInAction(() => {
        this.activeTab = "runs";
      });
      this.startRunsPolling(routineId, ROUTINE_RUN_POLL_GRACE_MS);
      await this.refreshRunPage(routineId);
      if (!this.ownsRunsSession(generation, routineId)) return;
      this.toastSuccess("RoutineDetail.testTriggerStarted");
    } finally {
      if (this.ownsRunsSession(generation, routineId)) {
        runInAction(() => {
          this.isStartingRun = false;
        });
      }
    }
  };

  private refreshRunPage = async (routineId: string): Promise<void> => {
    const generation = this.runsSessionGeneration;
    if (!this.ownsRunsSession(generation, routineId)) return;
    const previousConversationId = this.openedRun?.conversationId ?? null;

    try {
      const page = await this.requestFirstRunPage(routineId, generation);
      if (!this.ownsRunsSession(generation, routineId)) return;
      runInAction(() => {
        this.mergeFreshRunPage(page);
        this.runsRequestState = "ready";
      });
      this.runsPollFailureNotified = false;
      this.openRunConversationAfterRefresh(previousConversationId);
    } catch (error) {
      if (!this.ownsRunsSession(generation, routineId)) return;
      if (this.runsRequestState !== "ready") {
        runInAction(() => {
          this.runsRequestState = "error";
        });
      }
      this.reportRunsBackgroundError(error);
    }
  };

  private reportRunsBackgroundError(error: unknown): void {
    if (this.runsPollFailureNotified) return;
    this.runsPollFailureNotified = true;
    reportApplicationError(error);
  }

  pause = async (): Promise<boolean> => {
    if (!this.form.id || !this.canAdministerOtherRoutine || this.hasUnsavedChanges) return false;

    this.setIsLoading(true);
    try {
      const res = await pauseRoutineAction({ id: this.form.id });
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.applyRoutine(res.data);
      return true;
    } finally {
      this.setIsLoading(false);
    }
  };

  private applyRoutine = async (routine: RoutineDto) => {
    runInAction(() => {
      this.disabledReason = routine.enabled ? null : routine.disabledReason;
      this.onInitOrRefresh(routineFormFor(routine));
    });
    await this.refreshRoutineList();
  };

  private refreshRoutineList = async (): Promise<void> => {
    try {
      await this.rootStore.automationsStore.refresh();
    } catch (error) {
      reportApplicationError(error);
    }
  };

  loadFilterFields = async () => {
    if (this.filterFieldsLoadPromise) return this.filterFieldsLoadPromise;

    const promise = actionData(getRoutineFilterFieldsAction()).then(({ recordModel }) => {
      runInAction(() => {
        this.recordModel = recordModel ?? null;
      });
    });
    this.filterFieldsLoadPromise = promise;

    try {
      await promise;
    } finally {
      if (this.filterFieldsLoadPromise === promise) this.filterFieldsLoadPromise = null;
    }
  };

  get compiledCron(): string {
    const form = this.form;

    return cronForSchedule({
      preset: form?.schedulePreset ?? DEFAULT_ROUTINE_SCHEDULE.preset,
      hour: Number(form?.scheduleHour ?? DEFAULT_ROUTINE_SCHEDULE.hour),
      minute: Number(form?.scheduleMinute ?? DEFAULT_ROUTINE_SCHEDULE.minute),
      weekday: Number(form?.scheduleWeekday ?? DEFAULT_ROUTINE_SCHEDULE.weekday),
      dayOfMonth: Number(form?.scheduleDayOfMonth ?? DEFAULT_ROUTINE_SCHEDULE.dayOfMonth),
      expression: form?.cronExpression ?? "",
    });
  }

  useSchedulePreset = () => {
    if (!this.form || !this.canManage) return;
    this.form.schedulePreset = DEFAULT_ROUTINE_SCHEDULE.preset;
    this.form.cronExpression = DEFAULT_ROUTINE_SCHEDULE.expression;
  };

  get payload(): UpsertRoutineData {
    const form = toJS(this.form);
    const scheduled = form.triggerKind === RoutineTriggerKind.schedule;

    return {
      id: form.id,
      name: form.name,
      prompt: form.prompt,
      enabled: form.enabled,
      triggerKind: form.triggerKind,
      timezone: form.timezone,
      triggerEvents: scheduled ? [] : form.triggerEvents,
      recordTrigger:
        scheduled || !this.usesRecordTrigger ? null : form.recordSources?.length ? undefined : form.recordTrigger,
      recordSources: scheduled || !this.usesRecordTrigger ? null : form.recordSources,
      expectedSchemaRevision: !scheduled && this.usesRecordTrigger ? this.recordModel?.revision : undefined,
      cronExpression: scheduled ? this.compiledCron : null,
    };
  }

  delete = async (): Promise<boolean | MovedToTrash> => {
    if (!this.form.id) return false;

    this.setIsLoading(true);
    try {
      return await this.deleteById(this.form.id);
    } finally {
      this.setIsLoading(false);
    }
  };

  deleteById = async (id: string): Promise<boolean | MovedToTrash> => {
    if (!this.isAdmin) return false;

    const res = await deleteRoutineAction({ id });
    if (!res.ok) {
      toastZodErrorTree(res.error);
      return false;
    }

    if (this.form.id === id) this.close();
    await this.refreshRoutineList();
    return { trashBatchId: res.data.trashBatchId };
  };

  onSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!this.canManage) return;
    this.setIsLoading(true);

    try {
      const creating = !this.form.id;
      const replaces = this.replacesEventVersion;
      const res = await upsertRoutineAction(this.payload);

      if (res.ok) {
        this.replacesEventVersion = null;
        this.close();
        if (creating && replaces) {
          try {
            await replaces.replace();
          } catch (error) {
            reportApplicationError(error);
          }
        }
        await this.refreshRoutineList();
      } else this.setError(res.error);
    } finally {
      this.setIsLoading(false);
    }
  };
}
