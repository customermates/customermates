"use client";

import { observer } from "mobx-react-lite";
import { useEffect, useRef, type FocusEvent } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, History, Maximize2, Minimize2, Plus, X } from "lucide-react";

import { AgentTourOverlay } from "./agent-tour-overlay";

import { usePathname, useRouter } from "@/i18n/navigation";
import { useRootStore } from "@/core/stores/root-store.provider";
import { Button } from "@/components/ui/button";
import { MateOrb } from "@/components/mate/mate-orb";
import { useFileDrop } from "@/components/shared/use-file-drop";
import { assistantSurfaceProps, claimEscapeForAssistant } from "@/components/modal/assistant-surface";
import { focusLost } from "@/components/ui/late-focus";
import { InsideAssistantContext } from "@/components/ui/overlay-collision";
import { OVERLAY_RAISED_PANEL_LAYER_CLASS, OVERLAY_SCROLL_REGION } from "@/components/ui/overlay-contract";
import {
  captureOverlayFocusTarget,
  focusOverlayTarget,
  type OverlayFocusTarget,
  usableOverlayFocusTarget,
} from "@/components/ui/overlay-focus-target";
import { cn } from "@/core/utils/cn";

import { ActionTooltip, chatUiCopy } from "./chat-ui";
import { AgentComposer, AgentConversationLog } from "./agent-conversation";
import { AgentFileDropOverlay } from "./agent-composer-uploads";
import { AgentProgressStatus, AgentStatusAnnouncer } from "./agent-status-announcer";
import { ArchiveUndo, ConversationHistory } from "./conversation-history";
import { AgentStarterActions } from "./suggested-questions";
import { AgentRouteReloadBridge } from "./agent-route-reload";
import { AGENT_PANEL_BESIDE_CLASS, AGENT_PANEL_EXPANDED_BESIDE_CLASS } from "./agent-panel-place";
import { useAgentChatConfig } from "./use-agent-chat-config";
import { AgentUpgradePanel } from "./agent-upgrade-panel";

export const AgentChat = observer(function AgentChat() {
  const { agentChatStore: store, agentUiControlStore } = useRootStore();
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const routerRef = useRef(router);
  const wasOpenRef = useRef(store.isOpen);
  const pageFocusRef = useRef<OverlayFocusTarget | null>(null);
  const pendingNavigationRef = useRef<{
    path: string;
    resolve: (outcome: "navigated" | "timeout") => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  pathnameRef.current = pathname;
  routerRef.current = router;

  useAgentChatConfig(store);

  useEffect(() => {
    const pending = pendingNavigationRef.current;
    if (pending && pending.path.split("?")[0] === pathname) {
      clearTimeout(pending.timer);
      pendingNavigationRef.current = null;
      pending.resolve("navigated");
    }
  }, [pathname]);

  useEffect(() => {
    agentUiControlStore.registerNavigate(async (path) => {
      const targetPathname = path.split("?")[0];
      if (pathnameRef.current === path) return "navigated";
      const accepted = routerRef.current.push(path) as unknown as boolean;
      if (accepted === false) return "blocked";
      if (pathnameRef.current === targetPathname) return "navigated";

      const current = pendingNavigationRef.current;
      if (current) {
        clearTimeout(current.timer);
        current.resolve("timeout");
      }
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (pendingNavigationRef.current?.timer === timer) pendingNavigationRef.current = null;
          resolve("timeout");
        }, 8000);
        pendingNavigationRef.current = { path, resolve, timer };
      });
    });
    return () => {
      agentUiControlStore.registerNavigate(null);
      const pending = pendingNavigationRef.current;
      if (pending) {
        clearTimeout(pending.timer);
        pending.resolve("timeout");
        pendingNavigationRef.current = null;
      }
    };
  }, [agentUiControlStore]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = store.isOpen;
    const targetId = store.isOpen
      ? store.isHistoryOpen
        ? "agent-history-back"
        : "agent-composer"
      : wasOpen
        ? "nav-assistant"
        : null;
    if (!targetId) return;
    const opening = store.isOpen && !wasOpen;
    const closing = !store.isOpen;
    const pageFocus = closing ? pageFocusRef.current : null;
    if (closing) pageFocusRef.current = null;
    requestAnimationFrame(() => {
      const inPanel = Boolean(document.activeElement?.closest("#agent-panel-dialog"));
      if (!opening && !inPanel && !focusLost()) return;
      if (focusOverlayTarget(pageFocus)) return;
      const target =
        document.getElementById(targetId) ??
        (targetId === "nav-assistant"
          ? document.querySelector<HTMLElement>("[data-agent-focus-return]")
          : document.getElementById("agent-panel-dialog"));
      target?.focus();
    });
  }, [store.isHistoryOpen, store.isOpen]);

  function rememberPageFocus(from: EventTarget | null) {
    const target = from instanceof Element && !from.closest("[data-agent-surface]") ? from : null;
    if (usableOverlayFocusTarget(target)) pageFocusRef.current = captureOverlayFocusTarget(target);
  }

  if (store.enabled !== true) {
    return store.upgradePlan && store.isOpen ? (
      <AgentUpgradePanel plan={store.upgradePlan} onClose={store.close} />
    ) : null;
  }

  return (
    <>
      <AgentRouteReloadBridge />

      {store.isOpen && (
        <InsideAssistantContext.Provider value={true}>
          <AgentChatPanel onFocusEnter={rememberPageFocus} />
        </InsideAssistantContext.Provider>
      )}

      <AgentStatusAnnouncer />

      <AgentTourOverlay />
    </>
  );
});

const AgentChatPanel = observer(function AgentChatPanel({
  onFocusEnter,
}: {
  onFocusEnter: (from: EventTarget | null) => void;
}) {
  const { agentChatStore: store, agentUiControlStore } = useRootStore();
  const t = useTranslations();
  const copy = chatUiCopy(t);
  const surface = assistantSurfaceProps({
    right: "max(1rem, var(--safe-right))",
    bottom: "calc(max(1rem, var(--safe-bottom)) + var(--unsaved-changes-bar-clearance, 0px))",
    maxHeight: "calc(var(--overlay-block-budget) - var(--unsaved-changes-bar-clearance, 0px))",
  });

  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    surface.onFocus(event);
    if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
      onFocusEnter(event.relatedTarget);
  }

  const usage = store.usage;
  const blocked = usage?.blockedReason ?? null;
  const fileDrop = useFileDrop(!store.isHistoryOpen && !blocked, store.addComposerFiles);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || agentUiControlStore.active) return;
      if (document.querySelector('[data-streamdown="link-safety-modal"]')) return;
      if (claimEscapeForAssistant(event)) store.close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [agentUiControlStore, store]);

  return (
    <div
      {...surface}
      aria-label={t("AgentChat.title")}
      className={cn(
        "fixed flex flex-col overflow-hidden rounded-2xl border bg-card",
        OVERLAY_RAISED_PANEL_LAYER_CLASS,
        "shadow-2xl shadow-scrim/25 dark:shadow-scrim/80 dark:ring-1 dark:ring-border",
        store.isExpanded
          ? cn("h-[85dvh] w-180 max-w-[calc(100dvw-2rem)]", AGENT_PANEL_EXPANDED_BESIDE_CLASS)
          : cn("h-140 max-h-[calc(100dvh-2rem)] w-100 max-w-[calc(100dvw-2rem)]", AGENT_PANEL_BESIDE_CLASS),
      )}
      data-dragging={fileDrop.dragging || undefined}
      data-testid="agent-panel"
      id="agent-panel-dialog"
      role="dialog"
      tabIndex={-1}
      onFocus={handleFocus}
      {...fileDrop.handlers}
    >
      {fileDrop.dragging && <AgentFileDropOverlay />}

      <div className="flex items-center gap-2 px-3 py-2">
        {store.isHistoryOpen && (
          <ActionTooltip label={copy.back}>
            <Button
              aria-label={copy.back}
              className="text-muted-foreground"
              disabled={Boolean(store.historyMutationPending)}
              id="agent-history-back"
              size="icon-sm"
              variant="ghost"
              onClick={store.toggleHistory}
            >
              <ChevronLeft className="size-4" />
            </Button>
          </ActionTooltip>
        )}

        {!store.isHistoryOpen && <MateOrb className="mx-1 size-5" working={store.isWorking} />}

        <span className="mr-auto truncate text-sm font-medium">
          {store.isHistoryOpen ? copy.chats : (store.conversationTitle ?? copy.newChat)}
        </span>

        {!store.isHistoryOpen && (
          <ActionTooltip label={copy.history}>
            <Button
              aria-label={copy.history}
              className="text-muted-foreground"
              size="icon-sm"
              variant="ghost"
              onClick={store.toggleHistory}
            >
              <History className="size-4" />
            </Button>
          </ActionTooltip>
        )}

        <ActionTooltip label={copy.newChat}>
          <Button
            aria-label={copy.newChat}
            className="text-muted-foreground"
            disabled={store.isWorking || Boolean(store.historyMutationPending)}
            size="icon-sm"
            variant="ghost"
            onClick={store.newConversation}
          >
            <Plus className="size-4" />
          </Button>
        </ActionTooltip>

        <ActionTooltip label={store.isExpanded ? t("Common.actions.collapse") : t("Common.actions.expand")}>
          <Button
            aria-label={store.isExpanded ? t("Common.actions.collapse") : t("Common.actions.expand")}
            className="text-muted-foreground"
            size="icon-sm"
            variant="ghost"
            onClick={store.toggleExpanded}
          >
            {store.isExpanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </Button>
        </ActionTooltip>

        <ActionTooltip label={t("Common.actions.close")}>
          <Button
            aria-label={t("Common.actions.close")}
            className="text-muted-foreground"
            size="icon-sm"
            variant="ghost"
            onClick={store.close}
          >
            <X className="size-4" />
          </Button>
        </ActionTooltip>
      </div>

      {!store.isHistoryOpen && store.lastArchivedConversation && (
        <div className="px-3 pt-2">
          <ArchiveUndo />
        </div>
      )}

      {store.isHistoryOpen ? (
        <ConversationHistory />
      ) : store.items.length === 0 ? (
        <div className={cn(OVERLAY_SCROLL_REGION, "flex flex-col justify-end gap-6 px-6 py-8 text-center")}>
          <article
            aria-label={t("AgentChat.title")}
            className="animate-page-empty-in flex flex-col items-center gap-5 motion-reduce:animate-none"
          >
            <MateOrb className="size-10" />

            <div className="flex max-w-sm flex-col gap-2">
              <p className="text-base font-medium text-foreground">{t("AgentChat.greeting.headline")}</p>

              <p className="text-sm leading-relaxed text-muted-foreground">{t("AgentChat.greeting.subtitle")}</p>
            </div>
          </article>

          {!blocked && <AgentStarterActions />}

          <p className="text-xs text-muted-foreground">{t("AgentChat.greeting.support")}</p>
        </div>
      ) : (
        <AgentConversationLog />
      )}

      <AgentProgressStatus />

      {!store.isHistoryOpen && <AgentComposer />}
    </div>
  );
});
