"use client";

import type { ReactNode } from "react";
import type { RecordModelView, RecordType } from "@/features/records/record-model.schema";

import { useId } from "react";
import { observer } from "mobx-react-lite";
import { List, MoreHorizontal, Plus, Trash2 } from "lucide-react";

import { CONFIGURATION_TRASH_HREF } from "@/features/trash/trash-routes";
import { useTranslations } from "next-intl";

import { runUserAction } from "@/core/errors/report-application-error";
import { TopBarMenuButton, TopBarPrimaryButton } from "@/components/shared/top-bar-action-buttons";
import { IntlLink } from "@/i18n/navigation";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

import { recordChannelsField } from "@/features/records/record-channels";
import { useConfigurationDeletion } from "./use-configuration-deletion";
import { ConfigureListAddItems, type ConfigureListAddKind } from "./configure-list-add-items";

export type ConfigureAddKind = "list" | ConfigureListAddKind;

type Props = {
  ai: ReactNode;
  canDelete: boolean;
  canManage: boolean;
  disabled: boolean;
  selected?: RecordType;
  canAddSublist: boolean;
  onAdd: (kind: ConfigureAddKind) => void;
  model: RecordModelView;
  onDeleted: () => Promise<void>;
};

export const ConfigureTopBarActions = observer(function ConfigureTopBarActions({
  ai,
  canDelete,
  canManage,
  disabled,
  selected,
  canAddSublist,
  onAdd,
  model,
  onDeleted,
}: Props) {
  const t = useTranslations();
  const deniedId = useId();
  const deletion = useConfigurationDeletion(onDeleted);
  if (!canManage) return <div className="flex shrink-0 items-center gap-1">{ai}</div>;
  return (
    <div className="flex shrink-0 items-center gap-1">
      {ai}

      {!selected && (
        <TopBarMenuButton
          disabled={disabled}
          icon={MoreHorizontal}
          label={t("RecordModel.configurationDeletion.configureActions")}
        >
          <DropdownMenuItem asChild>
            <IntlLink href={CONFIGURATION_TRASH_HREF}>
              <Trash2 aria-hidden="true" />

              {t("NavigationBar.trash")}
            </IntlLink>
          </DropdownMenuItem>
        </TopBarMenuButton>
      )}

      {selected && (
        <TopBarMenuButton disabled={disabled} icon={MoreHorizontal} label={t("RecordModel.listActions")}>
          <DropdownMenuItem asChild>
            <IntlLink href={CONFIGURATION_TRASH_HREF}>
              <Trash2 aria-hidden="true" />

              {t("NavigationBar.trash")}
            </IntlLink>
          </DropdownMenuItem>

          <DropdownMenuItem
            aria-describedby={canDelete ? undefined : deniedId}
            disabled={!canDelete || deletion.isBusy}
            variant="destructive"
            onSelect={() =>
              runUserAction(() =>
                deletion.requestDelete(model, { kind: "type", id: selected.id }, selected.pluralLabel),
              )
            }
          >
            <Trash2 aria-hidden="true" />

            {t("RecordModel.configurationDeletion.deleteList")}
          </DropdownMenuItem>

          {!canDelete && (
            <DropdownMenuLabel className="max-w-64 text-xs font-normal text-muted-foreground" id={deniedId}>
              {t("RecordModel.configurationDeletion.deleteListDenied")}
            </DropdownMenuLabel>
          )}
        </TopBarMenuButton>
      )}

      {selected ? (
        <TopBarMenuButton primary disabled={disabled} icon={Plus} label={t("Common.actions.add")}>
          <DropdownMenuItem onSelect={() => onAdd("list")}>
            <List aria-hidden="true" />

            {t("RecordModel.addMenu.list")}
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <ConfigureListAddItems
            channels={!selected.embedded && !recordChannelsField(model, selected.id)}
            sublist={canAddSublist && !selected.embedded}
            onAdd={onAdd}
          />
        </TopBarMenuButton>
      ) : (
        <TopBarPrimaryButton disabled={disabled} label={t("RecordModel.createList")} onClick={() => onAdd("list")} />
      )}
    </div>
  );
});
