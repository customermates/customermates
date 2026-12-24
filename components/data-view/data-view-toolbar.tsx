"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { ReactNode } from "react";

import { ArrowDownToLine, ArrowUpFromLine, FileSpreadsheet, Share2, SlidersHorizontal, Workflow } from "lucide-react";
import { useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";

import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useAskAiAction } from "@/components/mate/ask-ai-action";
import { TopBarActionButton, TopBarMoreButton, TopBarPrimaryButton } from "@/components/shared/top-bar-action-buttons";
import { TopBarMenuRows, type TopBarMenuAction } from "@/components/shared/top-bar-menu";
import { useIsMobile } from "@/hooks/use-mobile";

import { DataViewDisplayOptions, displayOptionsInUse } from "./header/display-options";
import { FilterPopover } from "./header/filter-popover";
import { useViewAi } from "./views/use-view-ai";

const SHARE_MENU_CLASS = "w-80 max-w-[calc(100dvw-2rem)]";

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
  actions?: readonly TopBarMenuAction[];
  menuActions?: readonly TopBarMenuAction[];
  addMenu?: ReactNode;
  automateHref?: string;
  shareMenu?: ReactNode;
};

type ToolbarIds = Partial<
  Record<"askAi" | "automate" | "filter" | "displayOptions" | "more" | "share" | "add", string>
>;

function toolbarIds(anchorScope: string | undefined): ToolbarIds {
  if (!anchorScope) return {};
  return {
    askAi: `${anchorScope}-ask-ai`,
    automate: `${anchorScope}-automate`,
    filter: `${anchorScope}-filter`,
    displayOptions: `${anchorScope}-display-options`,
    more: `${anchorScope}-more`,
    share: `${anchorScope}-share`,
    add: `${anchorScope}-add`,
  };
}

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
  actions = [],
  menuActions = [],
  addMenu,
  automateHref,
  shareMenu,
}: Props<E>) {
  const t = useTranslations();
  const isMobile = useIsMobile();
  const [displayOptionsOpen, setDisplayOptionsOpen] = useState(false);
  const askAiAction = useAskAiAction();
  const ai = useViewAi(store, { registerPageContext: false });
  if (!store.isReady) return null;

  const ids = toolbarIds(anchorScope);
  const leading: TopBarMenuAction[] = [
    ...(ai.available ? [askAiAction({ anchorId: ids.askAi, onClick: ai.openCurrent })] : []),
    ...(automateHref
      ? [
          {
            id: "automate",
            anchorId: ids.automate,
            href: automateHref,
            icon: Workflow,
            label: t("AutomationRules.automate"),
          },
        ]
      : []),
  ];
  const canExport = Boolean(onExport) && store.canExport;
  const menuRows: TopBarMenuAction[] = [
    ...(canExport && onExportWorkbook
      ? [
          {
            id: "export-xlsx",
            icon: FileSpreadsheet,
            label: t("DataTransfer.export.xlsxAction"),
            onClick: onExportWorkbook,
          },
        ]
      : []),
    ...(canExport && onExport
      ? [{ id: "export", icon: ArrowDownToLine, label: t("DataTransfer.export.action"), onClick: onExport }]
      : []),
    ...(onImport && store.canExport && store.canCreate
      ? [{ id: "import", icon: ArrowUpFromLine, label: t("DataTransfer.import.action"), onClick: onImport }]
      : []),
    ...menuActions,
  ];
  const buttonRows: TopBarMenuAction[] = [
    ...leading,
    ...(showDisplayOptions
      ? [
          {
            id: "display-options",
            anchorId: ids.displayOptions,
            icon: SlidersHorizontal,
            label: t("Common.ariaLabels.tooltipFields"),
            marked: displayOptionsInUse(store),
            onClick: () => setDisplayOptionsOpen(true),
          },
        ]
      : []),
    ...actions,
  ];
  const buttons = buttonRows.length + [menuRows.length > 0, shareMenu].filter(Boolean).length;
  const folded = isMobile && (buttons > 1 || buttonRows.some((row) => row.count));

  return (
    <div className="flex items-center gap-1">
      {!folded && leading.map((action) => <TopBarActionButton key={action.id} action={action} />)}

      <FilterPopover id={ids.filter} searchLabel={searchLabel} store={store} />

      {showDisplayOptions && (
        <DataViewDisplayOptions
          anchorScope={anchorScope}
          folded={folded}
          id={ids.displayOptions}
          open={displayOptionsOpen}
          store={store}
          onOpenChange={setDisplayOptionsOpen}
        />
      )}

      {folded ? (
        <TopBarMoreButton
          anchorId={ids.more}
          data-transfer-menu=""
          menuClassName={shareMenu ? SHARE_MENU_CLASS : undefined}
          rows={[...buttonRows, ...menuRows]}
        >
          <TopBarMenuRows actions={buttonRows} />

          {buttonRows.length > 0 && menuRows.length > 0 && <DropdownMenuSeparator />}

          <TopBarMenuRows actions={menuRows} />

          {shareMenu && <DropdownMenuSeparator />}

          {shareMenu}
        </TopBarMoreButton>
      ) : (
        <>
          {actions.map((action) => (
            <TopBarActionButton key={action.id} action={action} />
          ))}

          {menuRows.length > 0 && (
            <TopBarMoreButton anchorId={ids.more} data-transfer-menu="" rows={menuRows}>
              <TopBarMenuRows actions={menuRows} />
            </TopBarMoreButton>
          )}

          {shareMenu && (
            <TopBarPrimaryButton
              anchorId={ids.share}
              icon={Share2}
              label={t("DataView.share.menu")}
              menu={shareMenu}
              menuClassName={SHARE_MENU_CLASS}
              variant="secondary"
            />
          )}
        </>
      )}

      {onAdd && store.canCreate && !addMenu && (
        <TopBarPrimaryButton anchorId={ids.add} label={addLabel ?? t("Common.actions.add")} onClick={onAdd} />
      )}

      {addMenu && store.canCreate && (
        <TopBarPrimaryButton anchorId={ids.add} label={addLabel ?? t("Common.actions.add")} menu={addMenu} />
      )}
    </div>
  );
});
