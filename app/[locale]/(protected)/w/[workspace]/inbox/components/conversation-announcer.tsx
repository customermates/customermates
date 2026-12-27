"use client";

import { observer } from "mobx-react-lite";
import { useEffect } from "react";

import { useRootStore } from "@/core/stores/root-store.provider";

type Props = {
  threadId: string;
};

export const ConversationAnnouncer = observer(function ConversationAnnouncer({ threadId }: Props) {
  const { messagingThreadDetailStore } = useRootStore();

  useEffect(() => messagingThreadDetailStore.enterScreen(threadId), [messagingThreadDetailStore, threadId]);

  return (
    <span aria-atomic="true" aria-live="polite" className="sr-only" role="status">
      {messagingThreadDetailStore.announcement}
    </span>
  );
});
