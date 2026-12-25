"use client";

import type { LucideIcon } from "lucide-react";

import { useRef } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { PanelLeftOpen, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { ItemActionsTrigger } from "@/components/ui/item-actions";
import { useAfterOverlayClose } from "@/components/ui/use-after-overlay-close";
import { runUserAction } from "@/core/errors/report-application-error";
import { useDataViewItemLayout } from "@/components/data-view/data-view-item-layout";
import { cn } from "@/core/utils/cn";

const TABLE_ROW_ACTIONS_SURFACE_CLASS =
  "absolute inset-y-0 right-0 p-1 bg-[var(--row-surface,var(--background))] bg-[image:linear-gradient(var(--row-tint,transparent),var(--row-tint,transparent))] opacity-0 transition-opacity before:pointer-events-none before:absolute before:inset-y-0 before:right-full before:w-4 before:[background:inherit] before:[mask-image:linear-gradient(to_right,transparent,black)] fine-hover:group-hover/item-actions:opacity-100 fine-hover:group-focus-within/item-actions:opacity-100 has-focus-visible:opacity-100 has-data-[state=open]:opacity-100 touch-input:w-10 touch-input:justify-center touch-input:opacity-100 touch-input:before:w-3";

const TABLE_ROW_ACTIONS_TRIGGER_CLASS =
  "aspect-square h-full w-auto rounded-md bg-[var(--row-surface,var(--background))] bg-[image:linear-gradient(var(--row-tint,transparent),var(--row-tint,transparent))] text-muted-foreground touch-input:h-7 touch-input:border-transparent touch-input:bg-transparent touch-input:bg-none touch-input:shadow-none";

export const RowActions = observer(function RowActions({
  name,
  contextAction,
  onOpen,
  extraActions,
  onDelete,
  deleteLabel,
  deleteIcon: DeleteIcon = Trash2,
}: {
  name: string;
  contextAction?: { label: string; icon: LucideIcon; onSelect: () => void };
  extraActions?: ReadonlyArray<{ key: string; label: string; icon: LucideIcon; onSelect: () => void }>;
  onOpen?: (returnFocusTo: HTMLElement | null) => void;
  onDelete?: () => unknown;
  deleteLabel?: string;
  deleteIcon?: LucideIcon;
}) {
  const t = useTranslations();
  const trigger = useRef<HTMLButtonElement>(null);
  const { defer, onCloseAutoFocus } = useAfterOverlayClose();
  const afterClose = (run: () => void, keepFocus = false) => defer(run, { keepFocus });
  const layout = useDataViewItemLayout();
  const actions = (
    <div
      className={cn(
        "flex items-center justify-end",
        layout !== "table" && "rounded-md",
        layout === "row" &&
          "absolute top-1/2 right-2 -translate-y-1/2 touch-input:static touch-input:translate-y-0 focus-within:bg-background group-hover/row:bg-background group-hover/row:bg-[image:linear-gradient(var(--accent),var(--accent))] group-data-[state=selected]/row:bg-background group-data-[state=selected]/row:bg-[image:linear-gradient(var(--selected),var(--selected))]",
        layout === "card" && "group-hover/card:bg-card",
        layout === "table" && TABLE_ROW_ACTIONS_SURFACE_CLASS,
      )}
      data-record-row-actions=""
    >
      <ItemActionsTrigger
        ref={trigger}
        className="touch-input:my-0"
        label={t("RecordModel.moreActions", { name })}
        menu={
          <>
            {contextAction && (
              <DropdownMenuItem onSelect={() => afterClose(contextAction.onSelect)}>
                <contextAction.icon className="size-4" />

                {contextAction.label}
              </DropdownMenuItem>
            )}

            {onOpen && (
              <DropdownMenuItem onSelect={() => afterClose(() => onOpen(trigger.current), true)}>
                <PanelLeftOpen className="size-4" />

                {t("RecordModel.openDetails")}
              </DropdownMenuItem>
            )}

            {extraActions?.map((extra) => (
              <DropdownMenuItem key={extra.key} onSelect={() => afterClose(extra.onSelect)}>
                <extra.icon className="size-4" />

                {extra.label}
              </DropdownMenuItem>
            ))}

            {onDelete && (
              <DropdownMenuItem variant="destructive" onSelect={() => afterClose(() => runUserAction(onDelete))}>
                <DeleteIcon className="size-4" />

                {deleteLabel ?? t("Common.actions.delete")}
              </DropdownMenuItem>
            )}
          </>
        }
        trigger={
          layout === "table" ? (
            <Button className={TABLE_ROW_ACTIONS_TRIGGER_CLASS} size={null} type="button" variant="secondary" />
          ) : undefined
        }
        onCloseAutoFocus={onCloseAutoFocus}
      />
    </div>
  );
  if (layout !== "table") return actions;
  return (
    <>
      <div aria-hidden className="touch-input:w-10" data-row-actions-space="" />

      {actions}
    </>
  );
});
