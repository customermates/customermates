"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { ArrowDownToLine, ArrowUpFromLine, FileSpreadsheet, MoreHorizontal, Workflow } from "lucide-react";
import type { ReactNode } from "react";

import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { AskAiAction } from "@/components/mate/ask-ai-action";
import { TopBarActionButton, TopBarPrimaryButton, TopBarMenuButton } from "@/components/shared/top-bar-action-buttons";
import { runUserAction } from "@/core/errors/report-application-error";

import { DataViewDisplayOptions } from "./header/display-options";
import { FilterPopover } from "./header/filter-popover";
import { useViewAi } from "./views/use-view-ai";

type Props<E extends HasId> = {
  store: BaseDataViewStore<E>;
  onAdd?: () => void;
  onExport?: () => Promise<void> | void;
  onExportWorkbook?: () => Promise<void> | void;
  onImport?: () => void;
  searchLabel?: string;
  showDisplayOptions?: boolean;
  anchorScope?: string;
  addLabel?: string;
  menuItems?: ReactNode;
  addMenu?: ReactNode;
  automateHref?: string;
  share?: ReactNode;
};

export const DataViewToolbar = observer(function DataViewToolbar<E extends HasId>({
  store,
  onAdd,
  onExport,
  onExportWorkbook,
  onImport,
  searchLabel,
  showDisplayOptions = true,
  anchorScope,
  addLabel,
  menuItems,
  addMenu,
  automateHref,
  share,
}: Props<E>) {
  const t = useTranslations();
  const ai = useViewAi(store, { registerPageContext: false });
  if (!store.isReady) return null;

  const canExport = Boolean(onExport) && store.canExport;
  const canImport = Boolean(onImport) && store.canExport && store.canCreate;
  const hasMenu = canExport || canImport || Boolean(menuItems);

  return (
    <div className="flex items-center gap-1">
      {ai.available && (
        <AskAiAction
          id={anchorScope ? `${anchorScope}-ask-ai` : undefined}
          placement="topbar"
          onClick={ai.openCurrent}
        />
      )}

      {automateHref && (
        <TopBarActionButton
          action={{
            id: `${anchorScope ?? "list"}-automate`,
            anchorId: anchorScope ? `${anchorScope}-automate` : undefined,
            href: automateHref,
            icon: Workflow,
            label: t("AutomationRules.automate"),
          }}
        />
      )}

      <FilterPopover id={anchorScope ? `${anchorScope}-filter` : undefined} searchLabel={searchLabel} store={store} />

      {showDisplayOptions && (
        <DataViewDisplayOptions
          anchorScope={anchorScope}
          id={anchorScope ? `${anchorScope}-display-options` : undefined}
          store={store}
        />
      )}

      {hasMenu && (
        <TopBarMenuButton
          anchorId={anchorScope ? `${anchorScope}-more` : undefined}
          data-transfer-menu=""
          icon={MoreHorizontal}
          label={t("DataView.moreActions")}
        >
          {canExport && onExportWorkbook && (
            <DropdownMenuItem onSelect={() => runUserAction(() => onExportWorkbook())}>
              <FileSpreadsheet className="size-4" />

              {t("DataTransfer.export.xlsxAction")}
            </DropdownMenuItem>
          )}

          {canExport && (
            <DropdownMenuItem onSelect={() => runUserAction(() => onExport?.())}>
              <ArrowDownToLine className="size-4" />

              {t("DataTransfer.export.action")}
            </DropdownMenuItem>
          )}

          {canImport && (
            <DropdownMenuItem onSelect={() => onImport?.()}>
              <ArrowUpFromLine className="size-4" />

              {t("DataTransfer.import.action")}
            </DropdownMenuItem>
          )}

          {menuItems}
        </TopBarMenuButton>
      )}

      {share}

      {onAdd && store.canCreate && !addMenu && (
        <TopBarPrimaryButton
          anchorId={anchorScope ? `${anchorScope}-add` : undefined}
          label={addLabel ?? t("Common.actions.add")}
          onClick={onAdd}
        />
      )}

      {addMenu && store.canCreate && (
        <TopBarPrimaryButton
          anchorId={anchorScope ? `${anchorScope}-add` : undefined}
          label={addLabel ?? t("Common.actions.add")}
          menu={addMenu}
        />
      )}
    </div>
  );
});
