"use client";

import { observer } from "mobx-react-lite";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";

import { trackAssistantClearance } from "@/components/ui/overlay-collision";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useClientReady } from "@/core/utils/use-client-ready";

import { agentChatOpenCookie, parseAgentChatOpenOverride } from "./agent-chat-open";

export const AgentPanelRoom = observer(function AgentPanelRoom({ defaultOpen }: { defaultOpen?: boolean }) {
  const { agentChatStore: store, appMode, userStore } = useRootStore();
  const searchParams = useSearchParams();
  const clientReady = useClientReady();
  const workspaceKey = userStore.user?.companyId;
  const takesRoom = clientReady
    ? store.takesRoom
    : (parseAgentChatOpenOverride(searchParams) ?? defaultOpen ?? appMode === "demo");
  const remembers = clientReady && store.enabled !== null && store.remembersOpenState;

  useEffect(() => {
    if (remembers && workspaceKey) document.cookie = agentChatOpenCookie(workspaceKey, takesRoom);
  }, [remembers, takesRoom, workspaceKey]);

  useLayoutEffect(trackAssistantClearance, [takesRoom, store.isExpanded]);

  if (!takesRoom) return null;

  return <span hidden data-agent-panel-room={store.isExpanded ? "expanded" : ""} />;
});
