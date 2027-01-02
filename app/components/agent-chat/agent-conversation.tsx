"use client";

import type { RefObject } from "react";

import { observer } from "mobx-react-lite";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUp, Paperclip, Square } from "lucide-react";

import {
  MessageDateSeparator,
  isSameDay,
} from "@/app/[locale]/(protected)/w/[workspace]/inbox/components/message-date-separator";
import { MessagesScrollContainer } from "@/components/scroll/messages-scroll-container";

import { Button } from "@/components/ui/button";
import { FOCUS_FRAME_CLASS } from "@/components/ui/focus-line";
import { Spinner } from "@/components/ui/spinner";
import { runUserAction } from "@/core/errors/report-application-error";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { cn } from "@/core/utils/cn";

import { ActionTooltip, chatUiCopy } from "./chat-ui";
import { AgentActivity, AgentChatItemView, consecutiveActivityItems, isWorkingActivityGroup } from "./agent-chat-items";
import { AgentInitialProgress } from "./agent-status-announcer";
import { AgentComposerContexts } from "./agent-composer-contexts";
import { AgentComposerTextInput } from "./agent-composer-text-input";
import { AgentComposerUploadErrors, AgentComposerUploads } from "./agent-composer-uploads";
import { AgentContextPicker } from "./agent-context-picker";
import { CreditBlockedNotice } from "./credit-blocked-notice";
import { StandardModeNotice } from "./standard-mode-notice";
import { QueuedPrompt } from "./queued-prompt";
import { UsageRing } from "./usage-ring";
import { useAgentChatStore, useAgentChatUiTargets } from "./agent-chat-store-context";

type ItemDayGroup = { key: string; date?: Date; indices: number[] };

function groupItemsByDay(items: readonly { id: string; at?: Date }[], withDates: boolean): ItemDayGroup[] {
  const groups: ItemDayGroup[] = [];

  items.forEach((item, index) => {
    const currentGroup = groups.at(-1);
    const startsDay = withDates && item.at && !(currentGroup?.date && isSameDay(currentGroup.date, item.at));

    if (currentGroup && !startsDay) {
      currentGroup.indices.push(index);
      return;
    }

    groups.push({ key: item.id, date: startsDay ? item.at : undefined, indices: [index] });
  });

  return groups;
}

export const AgentConversationLog = observer(function AgentConversationLog({
  className = "px-3",
  readOnly = false,
  scrollContainerRef,
  scrollFooterRef,
  scrollable = true,
  userLabel,
}: {
  className?: string;
  readOnly?: boolean;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  scrollFooterRef?: RefObject<HTMLElement | null>;
  scrollable?: boolean;
  userLabel?: string;
}) {
  const store = useAgentChatStore();
  const intlStore = useHydratedIntlStore();
  const t = useTranslations();
  const copy = chatUiCopy(t);
  const firstDate = store.items.find((item) => item.at)?.at;
  const hasMultipleDays = store.items.some((item) => item.at && firstDate && !isSameDay(firstDate, item.at));

  return (
    <MessagesScrollContainer
      className={className}
      jumpToLatestLabel={copy.jumpToLatest}
      latestItemKey={store.items.at(-1)?.id}
      loadOlderLabel={copy.loadOlderMessages}
      scrollContainerRef={scrollContainerRef}
      scrollFooterRef={scrollFooterRef}
      scrollKey={store.conversationId ?? "new"}
      scrollRegionLabel={t("AgentChat.title")}
      scrollable={scrollable}
      onTopReach={store.olderMessagesCursor ? store.loadOlderMessages : undefined}
    >
      <div aria-atomic="false" aria-busy={store.isWorking} aria-live="off" className="space-y-3" role="log">
        {store.olderMessagesPending && (
          <div className="flex justify-center py-1" role="status">
            <Spinner aria-label={copy.loadingOlderMessages} className="size-4 text-muted-foreground" />
          </div>
        )}

        {groupItemsByDay(store.items, intlStore.rendersZonedValues).map((group) => (
          <section key={group.key} className="space-y-3">
            {group.date && (
              <MessageDateSeparator date={group.date} hideToday={!store.olderMessagesCursor && !hasMultipleDays} />
            )}

            {group.indices.map((index) => {
              const item = store.items[index];

              if (item.kind === "activity") {
                return store.items[index - 1]?.kind === "activity" ? null : (
                  <ActivityGroup key={item.id} index={index} />
                );
              }

              return <AgentChatItemView key={item.id} item={item} readOnly={readOnly} userLabel={userLabel} />;
            })}
          </section>
        ))}

        <AgentInitialProgress />
      </div>
    </MessagesScrollContainer>
  );
});

export const AgentComposer = observer(function AgentComposer() {
  const store = useAgentChatStore();
  const uiTargets = useAgentChatUiTargets();
  const t = useTranslations();
  const [contextPickerOpen, setContextPickerOpen] = useState(false);
  const [contextPickerOpenedBySlash, setContextPickerOpenedBySlash] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const usage = store.usage;
  const blocked = usage?.blockedReason ?? null;

  const submit = () => {
    if (blocked) return;
    store.submitDraft();
  };

  return (
    <div className="px-3 pt-2 pb-3">
      <div
        className={cn(
          "rounded-xl border border-input bg-input-background p-2 shadow-xs transition-[color,box-shadow]",
          FOCUS_FRAME_CLASS,
        )}
      >
        {store.queuedPrompt && <QueuedPrompt />}

        {!blocked && usage && store.standardModeByUsage && <StandardModeNotice usage={usage} />}

        {blocked && usage ? (
          <CreditBlockedNotice usage={usage} />
        ) : (
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <AgentComposerTextInput
                id={uiTargets.composerId}
                label={t("AgentChat.placeholder")}
                placeholder={t("AgentChat.placeholder")}
                value={store.composerDraft}
                onChange={store.setComposerDraft}
                onContextShortcut={() => {
                  setContextPickerOpenedBySlash(true);
                  setContextPickerOpen(true);
                }}
                onInputFocus={store.dismissComposerStarter}
                onInputPointerDown={store.dismissComposerStarter}
                onPasteFiles={store.addComposerFiles}
                onRemovePreviousContext={store.removeLastComposerContext}
                onSubmit={submit}
              >
                <AgentComposerContexts contexts={store.composerContexts} onRemove={store.removeComposerContext} />

                <AgentComposerUploads />
              </AgentComposerTextInput>

              <div className="flex items-center gap-0.5">
                <AgentContextPicker
                  open={contextPickerOpen}
                  restoreComposerFocusOnEscape={contextPickerOpenedBySlash}
                  onOpenChange={(open) => {
                    if (open) setContextPickerOpenedBySlash(false);
                    setContextPickerOpen(open);
                  }}
                />

                <input
                  ref={filePicker}
                  multiple
                  aria-hidden="true"
                  className="hidden"
                  data-testid="agent-file-input"
                  tabIndex={-1}
                  type="file"
                  onChange={(event) => {
                    const picked = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    store.addComposerFiles(picked);
                  }}
                />

                <ActionTooltip label={t("AgentChat.files.attach")}>
                  <Button
                    aria-label={t("AgentChat.files.attach")}
                    className="shrink-0"
                    data-testid="agent-file-attach"
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => filePicker.current?.click()}
                  >
                    <Paperclip aria-hidden className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
            </div>

            <UsageRing />

            {store.isWorking ? (
              <ActionTooltip label={t("AgentChat.stop")}>
                <Button
                  aria-label={t("AgentChat.stop")}
                  className="size-9 shrink-0 rounded-full border-destructive/60 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={!store.canInterrupt}
                  size="icon"
                  variant="secondary"
                  onClick={() => runUserAction(() => store.interrupt())}
                >
                  <Square className="size-3.5" />
                </Button>
              </ActionTooltip>
            ) : (
              <ActionTooltip label={t("AgentChat.send")}>
                <Button
                  aria-label={t("AgentChat.send")}
                  className="size-9 shrink-0 rounded-full"
                  disabled={
                    !store.composerDraft.trim() || Boolean(store.queuedPrompt) || store.hasPendingComposerUploads
                  }
                  size="icon"
                  onClick={submit}
                >
                  <ArrowUp className="size-4" />
                </Button>
              </ActionTooltip>
            )}
          </div>
        )}

        {!blocked && <AgentComposerUploadErrors />}
      </div>
    </div>
  );
});

const ActivityGroup = observer(function ActivityGroup({ index }: { index: number }) {
  const store = useAgentChatStore();
  const items = consecutiveActivityItems(store.items, index);

  return (
    <AgentActivity
      isTrailing={index + items.length === store.items.length}
      isWorking={isWorkingActivityGroup(store.items, index, store.isWorking)}
      items={items}
      onReviewProposal={(proposal) => {
        store.reviewViewProposal(proposal);
        store.close();
      }}
    />
  );
});
