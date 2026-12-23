"use client";

import type { ReactNode } from "react";
import type { GetResult } from "@/core/base/base-get.interactor";
import type { AutomationRecipe } from "@/features/automation-rules/recipes";
import type { AutomationListItemDto } from "@/features/automation-rules/automations-list.schema";
import type { AutomationBuilderContext } from "./automation-builder.store";
import type { AutomationBuilderModel } from "./automation-builder-model";
import type { WebhookOption } from "./automation-webhook-options";
import type { AgentRuntimeAvailability } from "@/features/automation-rules/agent-runtime-availability";
import type { FocusKind } from "@/components/focus/focus-href";

import { History, Pause, Play, Plus } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { useSetTopBarActions } from "@/app/components/topbar-actions-context";
import { DataViewContent } from "@/components/data-view/data-view-content";
import { DataViewEmpty } from "@/components/data-view/data-view-empty";
import { DataViewLayout } from "@/components/data-view/data-view-layout";
import { resolveDataViewPageState, resolveDataViewView } from "@/components/data-view/data-view-state";
import { DataViewToolbar } from "@/components/data-view/data-view-toolbar";
import { RowActions } from "@/components/data-view/row-actions";
import { useDataViewSync } from "@/components/data-view/use-data-view-sync";
import { useFocusTarget } from "@/components/focus/focus-target";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { PageState } from "@/components/page-state/page-state";
import { Button } from "@/components/ui/button";
import { Action, Resource } from "@/generated/prisma";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { browserTimeZone } from "@/core/utils/time-zone";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";

import { deleteAutomationRuleAction, getAutomationRoutineAction } from "../actions";
import { AutomationBuilderModal } from "./automation-builder-modal";
import { AutomationCreatePalette } from "./automation-create-palette";
import { AutomationCreatePaletteStore } from "./automation-create-palette.store";
import { openFocusedRoutine } from "./automation-focus";
import { agentPromptOf, draftWithAgentStep } from "./automation-start-handoff";
import { showsRoutinesOnly } from "./automation-kind-filter";
import { type AutomationsPrefill, prefillOpening } from "./automation-prefill";
import {
  type AutomationViewer,
  canDeleteAutomation,
  canToggleAutomation,
  toggleAutomation,
} from "./automation-row-actions";
import { AutomationsPageSkeleton } from "./automations-page-skeleton";
import { AutomationsTruncatedNotice } from "./automations-truncated-notice";
import { useAutomationColumns } from "./use-automation-columns";

export type { AutomationsPrefill };

type Props = {
  initial: GetResult<AutomationListItemDto>;
  model: AutomationBuilderModel;
  runtimes: AgentRuntimeAvailability;
  webhooks: WebhookOption[] | null;
  composer: boolean;
  cloud: boolean;
  canCreateRoutine: boolean;
  prefill: AutomationsPrefill;
};

const FOCUS_KINDS: FocusKind[] = ["routine"];

const columnStyle = (columnId: string) =>
  columnId === "name" ? { emphasis: true, flexible: true } : columnId === "starts" ? { flexible: true } : undefined;

const phoneRow = { details: ["starts", "lastRunAt"], labelled: ["lastRunAt"], status: "enabled" };

const AutomationsPageViewContent = observer(function AutomationsPageView({
  initial,
  model,
  runtimes,
  webhooks,
  composer,
  cloud,
  canCreateRoutine,
  prefill,
}: Props) {
  const { automationsStore, automationBuilderStore, routineModalStore, userStore } = useRootStore();
  const t = useTranslations();
  const { showConfirmation, showTrashConfirmation } = useDeleteConfirmation();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const prefillApplied = useRef(false);
  const [createPalette] = useState(() => new AutomationCreatePaletteStore(automationBuilderStore));

  useDataViewSync(automationsStore, initial);

  const context = useCallback(
    (): AutomationBuilderContext => ({
      model,
      runtimes,
      webhooks,
      composer,
      cloud,
      timezone: browserTimeZone(),
    }),
    [cloud, composer, model, runtimes, webhooks],
  );
  const refresh = useCallback(() => automationsStore.refresh(), [automationsStore]);
  const refreshAfterSave = useCallback(() => runUserAction(refresh), [refresh]);

  const openNew = useCallback(
    (typeId?: string) => createPalette.open({ context: context(), onSaved: refreshAfterSave, typeId }),
    [context, createPalette, refreshAfterSave],
  );

  const canCreate = automationsStore.canCreate;

  useEffect(() => {
    automationBuilderStore.setScheduleHandoff(
      canCreateRoutine
        ? (draft, replacement) =>
            runUserAction(() =>
              routineModalStore.openForCreate({
                name: draft.name.trim() || undefined,
                prompt: agentPromptOf(draft),
                replacesEventVersion: replacement,
              }),
            )
        : null,
    );
    routineModalStore.setEventHandoff(
      canCreate
        ? (seed) =>
            automationBuilderStore.openForCreate(context(), refreshAfterSave, {
              draft: draftWithAgentStep(context(), seed),
            })
        : null,
    );
    return () => {
      automationBuilderStore.setScheduleHandoff(null);
      routineModalStore.setEventHandoff(null);
    };
  }, [automationBuilderStore, canCreate, canCreateRoutine, context, refreshAfterSave, routineModalStore]);

  useEffect(() => {
    if (!prefill || prefillApplied.current) return;
    prefillApplied.current = true;
    const ctx = context();
    const opening = prefillOpening(prefill, { canCreate, model: ctx.model, timezone: ctx.timezone });
    if (opening?.draft) automationBuilderStore.openForCreate(ctx, refreshAfterSave, opening);
    else if (opening) createPalette.open({ context: ctx, onSaved: refreshAfterSave, typeId: opening.typeId });
  }, [automationBuilderStore, canCreate, context, createPalette, prefill, refreshAfterSave]);

  const openItem = useCallback(
    (item: AutomationListItemDto, pane?: "runs") => {
      if (item.rule) {
        automationBuilderStore.openForRule(context(), item.rule, refreshAfterSave, { pane });
        return;
      }
      const { routine } = item;
      if (!routine) return;
      runUserAction(async () => {
        await routineModalStore.openForEdit(routine);
        if (pane === "runs") routineModalStore.setActiveTab("runs");
      });
    },
    [automationBuilderStore, context, refreshAfterSave, routineModalStore],
  );

  const userId = userStore.user?.id;
  const isAdmin = routineModalStore.isAdmin;
  const viewer = useCallback(
    (): AutomationViewer => ({
      userId,
      isAdmin,
      canUpdate: userStore.can(Resource.routines, Action.update),
      canDelete: userStore.can(Resource.routines, Action.delete),
    }),
    [isAdmin, userId, userStore],
  );
  const canToggle = useCallback((item: AutomationListItemDto) => canToggleAutomation(item, viewer()), [viewer]);

  const toggle = useCallback(
    async (item: AutomationListItemDto, enabled: boolean) => {
      setPendingId(item.id);
      try {
        const result = await toggleAutomation(item, enabled, { userId });
        if (!result.ok) toastZodErrorTree(result.error);
        await refresh();
      } finally {
        setPendingId(null);
      }
    },
    [refresh, userId],
  );

  const remove = useCallback(
    (item: AutomationListItemDto) => {
      if (item.kind === "routine") {
        showTrashConfirmation(
          () => routineModalStore.deleteById(item.id),
          item.name,
          undefined,
          () => refresh(),
        );
        return;
      }
      showConfirmation({
        title: t("AutomationRules.deleteTitle"),
        message: t("AutomationRules.deleteMessage", { name: item.name }),
        confirmLabel: t("Common.actions.delete"),
        confirmVariant: "destructive",
        successKey: "Common.notifications.deleted",
        onConfirm: async () => {
          const result = await deleteAutomationRuleAction({ id: item.id });
          if (!result.ok) {
            toastZodErrorTree(result.error);
            return false;
          }
          await refresh();
          return true;
        },
      });
    },
    [refresh, routineModalStore, showConfirmation, showTrashConfirmation, t],
  );

  const columns = useAutomationColumns({
    model,
    pendingId,
    canToggle,
    onToggle: (item, enabled) => runUserAction(() => toggle(item, enabled)),
  });

  const rowActions = useCallback(
    (item: AutomationListItemDto) => (
      <RowActions
        extraActions={[
          ...(canToggle(item)
            ? [
                {
                  key: "toggle",
                  label: item.enabled ? t("Automations.rowActions.pause") : t("Automations.rowActions.resume"),
                  icon: item.enabled ? Pause : Play,
                  onSelect: () => runUserAction(() => toggle(item, !item.enabled)),
                },
              ]
            : []),
          {
            key: "history",
            label: t("Automations.rowActions.history"),
            icon: History,
            onSelect: () => openItem(item, "runs"),
          },
        ]}
        name={item.name}
        onDelete={canDeleteAutomation(item, viewer()) ? () => remove(item) : undefined}
        onOpen={() => openItem(item)}
      />
    ),
    [canToggle, openItem, remove, t, toggle, viewer],
  );

  const view = resolveDataViewView(automationsStore.viewMode, automationsStore.canBoard);
  const pageState = resolveDataViewPageState({
    explicitlyUnpaginated: false,
    hasActiveQuery: Boolean(automationsStore.searchTerm?.trim()) || (automationsStore.filters?.length ?? 0) > 0,
    isGrouped: automationsStore.isGrouped,
    itemCount: automationsStore.items.length,
    request: automationsStore.dataRequest,
    total: automationsStore.pagination?.total,
  });
  const routinesOnly = showsRoutinesOnly(automationsStore.filters);
  const descriptor = routinesOnly
    ? { title: t("RoutinesCard.emptyTitle"), body: t("RoutinesCard.emptyBody") }
    : { title: t("AutomationRules.emptyTitle"), body: t("AutomationRules.emptyBody") };

  const onRoutineRecipe = useCallback(
    (recipe: AutomationRecipe, text: { title: string; prompt: string }) => {
      runUserAction(() =>
        routineModalStore.openForCreate({
          name: text.title,
          prompt: text.prompt,
          cron: recipe.trigger.kind === "schedule" ? recipe.trigger.cron : undefined,
        }),
      );
    },
    [routineModalStore],
  );

  const topBarNode = useMemo(
    () => (
      <DataViewToolbar
        addLabel={t("AutomationRules.new")}
        anchorScope="automations"
        searchLabel={t("Common.filters.searchFields.routines")}
        store={automationsStore}
        onAdd={() => openNew()}
      />
    ),
    [automationsStore, openNew, t],
  );
  useSetTopBarActions(topBarNode);

  useFocusTarget(
    FOCUS_KINDS,
    (target) => {
      runUserAction(() =>
        openFocusedRoutine(target.id, {
          items: automationsStore.items,
          openItem,
          loadRoutine: (id) => getAutomationRoutineAction({ id }),
          openRoutine: (routine) => routineModalStore.openForEdit(routine),
          onMissing: (error) => toastZodErrorTree(error),
        }),
      );
      return true;
    },
    pageState !== "loading",
  );

  let body: ReactNode;
  switch (pageState) {
    case "error":
      body = (
        <PageState
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => automationsStore.setQueryOptions({ forceRefresh: true })}
            >
              {t("ErrorCard.retry")}
            </Button>
          }
          description={t("ErrorCard.contactSupport")}
          state="error"
          title={t("ErrorCard.title")}
        />
      );
      break;
    case "loading":
      body = (
        <PageState
          background={<AutomationsPageSkeleton view={view} />}
          label={t("PageState.loading")}
          state="loading"
        />
      );
      break;
    case "filtered-empty":
      body = <DataViewEmpty descriptor={descriptor} reason="filtered" store={automationsStore} />;
      break;
    case "true-empty":
      body = (
        <DataViewEmpty
          action={
            automationsStore.canCreate ? (
              <Button size="sm" variant="secondary" onClick={() => openNew()}>
                <Plus aria-hidden="true" className="size-4" />

                {t("AutomationRules.new")}
              </Button>
            ) : undefined
          }
          actionLabel={t("AutomationRules.new")}
          background={<AutomationsPageSkeleton animated={false} view={view} />}
          descriptor={descriptor}
          reason="true-empty"
          store={automationsStore}
          onAdd={() => openNew()}
        />
      );
      break;
    case "content":
      body = (
        <DataViewContent
          columnStyle={columnStyle}
          columns={columns}
          phoneRow={phoneRow}
          rowActions={rowActions}
          rowLabel={(item) => item.name}
          store={automationsStore}
          view={view}
          onRowClick={(item) => openItem(item)}
        />
      );
      break;
    default: {
      const exhaustive: never = pageState;
      body = exhaustive;
    }
  }

  return (
    <>
      <AutomationsTruncatedNotice truncated={automationsStore.truncated === true} />

      <DataViewLayout
        showPagination={pageState === "content" && view !== "board" && !automationsStore.isGrouped}
        store={automationsStore}
      >
        {body}
      </DataViewLayout>

      <AutomationCreatePalette store={createPalette} onRoutineRecipe={onRoutineRecipe} />

      <AutomationBuilderModal store={automationBuilderStore} />
    </>
  );
});

export const AutomationsPageView = serverRenderedClient(AutomationsPageViewContent);
