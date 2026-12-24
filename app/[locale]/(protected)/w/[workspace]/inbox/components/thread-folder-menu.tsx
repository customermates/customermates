"use client";

import type { AppModalActionProps } from "@/components/modal/app-modal-action";

import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { Folder, FolderInput } from "lucide-react";
import { Action, Resource } from "@/generated/prisma";

import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { TopBarActionButtons, TopBarMenuButton, TopBarMoreButton } from "@/components/shared/top-bar-action-buttons";
import { TopBarMenuRows } from "@/components/shared/top-bar-menu";
import { TruncatedText } from "@/components/shared/truncated-text";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";
import { runUserAction } from "@/core/errors/report-application-error";
import { emailMoveTargets } from "@/ee/messaging/email-folders";
import { useIsMobile } from "@/hooks/use-is-mobile";

export const ThreadFolderMenu = observer(({ actions }: { actions: readonly AppModalActionProps[] }) => {
  const t = useTranslations();
  const isMobile = useIsMobile();
  const { userStore, messagingThreadDetailStore: detail } = useRootStore();
  const intlStore = useHydratedIntlStore();
  const context = detail.folderContext;
  const thread = detail.thread;
  const buttons = <TopBarActionButtons actions={actions} />;
  if (!context?.canMove || !thread || !userStore.can(Resource.inboxMessages, Action.update)) return buttons;

  const targets = emailMoveTargets(context.folders, thread.provider)
    .map((entry) => ({ id: entry.id, name: entry.name?.trim() || t("Common.unnamed") }))
    .sort((left, right) => intlStore.collator.compare(left.name, right.name));
  if (targets.length === 0) return buttons;

  const moving = detail.movingThreadIds.has(thread.id);
  const label = t("Inbox.folders.moveConversation");
  const folders = (
    <>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>

      {targets.map((entry) => (
        <DropdownMenuItem
          key={entry.id}
          disabled={moving}
          onSelect={() => runUserAction(() => detail.moveToFolder(entry.id))}
        >
          <Folder />

          <TruncatedText className="max-w-64">{entry.name}</TruncatedText>
        </DropdownMenuItem>
      ))}
    </>
  );

  if (isMobile && actions.length > 0) {
    return (
      <TopBarMoreButton data-thread-folder-move anchorId="inbox-thread-folder" busy={moving} rows={actions}>
        {folders}

        <DropdownMenuSeparator />

        <TopBarMenuRows actions={actions} />
      </TopBarMoreButton>
    );
  }

  return (
    <>
      <TopBarMenuButton
        data-thread-folder-move
        anchorId="inbox-thread-folder"
        busy={moving}
        disabled={moving}
        icon={FolderInput}
        label={label}
      >
        {folders}
      </TopBarMenuButton>

      {buttons}
    </>
  );
});
