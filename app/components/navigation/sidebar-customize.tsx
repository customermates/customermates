"use client";

import type { Active, DragEndEvent, DragOverEvent, DragStartEvent, Over } from "@dnd-kit/core";
import type { NavGroup, NavItem } from "./nav-main";
import type { MoveTarget } from "./nav-sections";
import type { ResolvedSidebar, SidebarContainer, SidebarSection } from "./sidebar-layout";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ListPlus, RotateCcw } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { createPortal } from "react-dom";

import { AppModal, AppModalTitle } from "@/components/modal/app-modal";
import { APP_MODAL_TITLE_CLASS } from "@/components/modal/app-modal-heading";
import { useDeleteConfirmation } from "@/components/modal/hooks/use-delete-confirmation";
import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardHeader } from "@/components/card/app-card-header";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { ItemActions, ItemActionsTrigger } from "@/components/ui/item-actions";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DragHandle } from "@/components/shared/drag-handle";
import { Icon } from "@/components/shared/icon";
import { useSortableAnnouncements } from "@/components/shared/use-sortable-announcements";
import { useRootStore } from "@/core/stores/root-store.provider";
import { runUserAction } from "@/core/errors/report-application-error";
import { cn } from "@/core/utils/cn";
import { SIDEBAR_SECTION_NAME_MAX } from "@/features/p13n/sidebar-layout.schema";

import {
  createSidebarSection,
  entryPosition,
  moveTargets,
  SidebarItemMenuItems,
  useDeleteSidebarSection,
  useResolvedSidebar,
} from "./nav-sections";
import {
  SECTION_KEY_PREFIX,
  containerOf,
  entryKey,
  itemDropTarget,
  moveSidebarEntry,
  moveSidebarItem,
  renameSidebarSection,
  runsOf,
  sectionLabel,
  sectionsOf,
  setSidebarItemHidden,
  shiftSidebarEntry,
  sidebarLayoutOf,
} from "./sidebar-layout";

const DROP_SUFFIX = ":items";

type Props = {
  groups: NavGroup[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function sectionDragId(id: string) {
  return SECTION_KEY_PREFIX + id;
}

function sectionFromDropId(id: string) {
  return id.slice(SECTION_KEY_PREFIX.length).replace(DROP_SUFFIX, "");
}

export const SidebarCustomize = observer(({ groups, open, onOpenChange }: Props) => {
  const t = useTranslations();
  const dndId = useId();
  const { sidebarLayoutStore } = useRootStore();
  const { showConfirmation } = useDeleteConfirmation();
  const deleteSection = useDeleteSidebarSection(groups);
  const stored = useResolvedSidebar(groups);
  const [draft, setDraft] = useState<ResolvedSidebar | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const resolved = draft ?? stored;
  const items = new Map(groups.flatMap((group) => group.items.map((item) => [item.key, item])));
  const isKnown = (item: string) => items.has(item);
  const isItemShown = (item: string) => isKnown(item) && !resolved.hidden.has(item);
  const isEntryShown = (key: string) => key.startsWith(SECTION_KEY_PREFIX) || isKnown(key);
  const targets = moveTargets(groups, resolved, t("SidebarCustomize.topLevel"));
  const topLevelKeys = resolved.entries.map(entryKey).filter(isEntryShown);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function save(next: ResolvedSidebar) {
    runUserAction(() => sidebarLayoutStore.save(sidebarLayoutOf(next)));
  }

  function newSection(item?: string) {
    const next = createSidebarSection(resolved, t("SidebarCustomize.newSectionName"), item);
    save(next.resolved);
    setRenaming(next.id);
  }

  function reset() {
    onOpenChange(false);
    showConfirmation({
      title: t("SidebarCustomize.resetTitle"),
      message: t("SidebarCustomize.resetMessage"),
      confirmLabel: t("SidebarCustomize.reset"),
      successKey: "SidebarCustomize.resetDone",
      onConfirm: () => sidebarLayoutStore.save(null),
    });
  }

  function itemTarget(
    current: ResolvedSidebar,
    overId: string,
  ): { container: SidebarContainer; index?: number } | null {
    if (overId.startsWith(SECTION_KEY_PREFIX)) return { container: sectionFromDropId(overId) };
    return itemDropTarget(current, overId);
  }

  function entryTarget(current: ResolvedSidebar, overId: string): string | null {
    if (overId.startsWith(SECTION_KEY_PREFIX)) return sectionDragId(sectionFromDropId(overId));
    const container = containerOf(current, overId);
    if (container === undefined) return null;
    return container === null ? overId : sectionDragId(container);
  }

  function handleDragStart({ active }: DragStartEvent) {
    setDraft(stored);
    setActiveId(String(active.id));
  }

  function handleDragOver({ active, over }: DragOverEvent) {
    const id = String(active.id);
    if (!draft || !over || id.startsWith(SECTION_KEY_PREFIX)) return;
    const target = itemTarget(draft, String(over.id));
    const source = containerOf(draft, id);
    if (!target || source === undefined || source === target.container) return;
    setDraft(moveSidebarItem(draft, id, target.container, target.index));
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    const current = draft;
    const id = String(active.id);
    setDraft(null);
    setActiveId(null);
    if (!current || !over) return;
    const overId = String(over.id);
    let next = current;
    if (id.startsWith(SECTION_KEY_PREFIX)) {
      const target = entryTarget(current, overId);
      if (target) next = moveSidebarEntry(current, id, target);
    } else {
      const target = itemTarget(current, overId);
      if (target && target.index !== undefined && containerOf(current, id) === target.container)
        next = moveSidebarItem(current, id, target.container, target.index);
    }
    if (JSON.stringify(sidebarLayoutOf(next)) !== JSON.stringify(sidebarLayoutOf(stored))) save(next);
  }

  function nameOf(id: string) {
    const section = sectionsOf(resolved).find((candidate) => sectionDragId(candidate.id) === id);
    return section ? sectionLabel(groups, section) : items.get(id)?.title;
  }

  function placeOf(active: Active, over: Over) {
    const id = String(active.id);
    const overId = String(over.id);
    if (id.startsWith(SECTION_KEY_PREFIX)) {
      const target = entryTarget(resolved, overId);
      return target ? { place: topLevelKeys.indexOf(target) + 1, total: topLevelKeys.length } : null;
    }
    const target = itemTarget(resolved, overId);
    if (!target) return null;
    const section = sectionsOf(resolved).find((candidate) => candidate.id === target.container);
    const keys = section ? section.items.filter(isKnown) : topLevelKeys;
    const total = keys.includes(id) ? keys.length : keys.length + 1;
    const index = keys.indexOf(overId);
    return {
      group: section ? sectionLabel(groups, section) : t("SidebarCustomize.topLevel"),
      place: index < 0 ? total : index + 1,
      total,
    };
  }

  const accessibility = useSortableAnnouncements(nameOf, placeOf);
  const activeItem = activeId && !activeId.startsWith(SECTION_KEY_PREFIX) ? items.get(activeId) : undefined;
  const activeSection = activeId?.startsWith(SECTION_KEY_PREFIX)
    ? sectionsOf(resolved).find((section) => sectionDragId(section.id) === activeId)
    : undefined;

  function editorItem(key: string) {
    const item = items.get(key);
    if (!item) return null;
    return (
      <EditorItem
        key={key}
        droppable={!activeSection}
        isShown={isItemShown}
        item={item}
        resolved={resolved}
        targets={targets}
        onChange={save}
        onNewSection={newSection}
      />
    );
  }

  return (
    <AppModal
      titleInContent
      actions={[
        {
          id: "sidebar-customize-new-section",
          icon: ListPlus,
          label: t("SidebarCustomize.newSection"),
          onClick: () => newSection(),
        },
        ...(sidebarLayoutStore.layout
          ? [{ id: "sidebar-customize-reset", icon: RotateCcw, label: t("SidebarCustomize.reset"), onClick: reset }]
          : []),
      ]}
      open={open}
      size="md"
      title={t("SidebarCustomize.title")}
      onClose={() => onOpenChange(false)}
    >
      <AppCard>
        <AppCardHeader className="flex-col items-start gap-1">
          <AppModalTitle className={APP_MODAL_TITLE_CLASS}>{t("SidebarCustomize.title")}</AppModalTitle>

          <p className="text-sm text-muted-foreground">{t("SidebarCustomize.hint")}</p>
        </AppCardHeader>

        <AppCardBody>
          <DndContext
            accessibility={accessibility}
            collisionDetection={closestCenter}
            id={dndId}
            sensors={sensors}
            onDragCancel={() => {
              setDraft(null);
              setActiveId(null);
            }}
            onDragEnd={handleDragEnd}
            onDragOver={handleDragOver}
            onDragStart={handleDragStart}
          >
            <SortableContext items={topLevelKeys} strategy={verticalListSortingStrategy}>
              <div className="flex flex-col gap-3">
                {runsOf(resolved.entries, isKnown).map((run) => {
                  if (run.kind === "items") {
                    return (
                      <ul
                        key={run.key}
                        aria-label={t("SidebarCustomize.topLevel")}
                        className="flex flex-col rounded-lg border bg-card py-1"
                        data-customize-top-level=""
                      >
                        {run.items.map(editorItem)}
                      </ul>
                    );
                  }
                  const section = run.section;
                  const key = sectionDragId(section.id);
                  const position = entryPosition(resolved, key, isEntryShown);
                  return (
                    <EditorSection
                      key={section.id}
                      activeId={activeId}
                      canMoveDown={position.canMoveDown}
                      canMoveUp={position.canMoveUp}
                      items={items}
                      label={sectionLabel(groups, section)}
                      renaming={renaming === section.id}
                      section={section}
                      onDelete={() => {
                        onOpenChange(false);
                        deleteSection(section.id, sectionLabel(groups, section));
                      }}
                      onMove={(by) => save(shiftSidebarEntry(resolved, key, by, isEntryShown))}
                      onRename={(name) => {
                        setRenaming(null);
                        const renamed = renameSidebarSection(resolved, section.id, name, sectionLabel(groups, section));
                        if (renamed) save(renamed);
                      }}
                      onStartRename={() => setRenaming(section.id)}
                    >
                      {section.items.map(editorItem)}
                    </EditorSection>
                  );
                })}
              </div>
            </SortableContext>

            {typeof document !== "undefined" &&
              createPortal(
                <DragOverlay>
                  {activeItem ? (
                    <div className="flex items-center gap-2 rounded-md border bg-card px-2 py-1.5 text-sm shadow-md">
                      <Icon className="size-4 shrink-0 text-muted-foreground" icon={activeItem.icon} />

                      <span className="truncate">{activeItem.title}</span>
                    </div>
                  ) : activeSection ? (
                    <div className="rounded-md border bg-card px-3 py-2 text-sm font-medium shadow-md">
                      {sectionLabel(groups, activeSection)}
                    </div>
                  ) : null}
                </DragOverlay>,
                document.body,
              )}
          </DndContext>
        </AppCardBody>
      </AppCard>
    </AppModal>
  );
});

type SectionProps = {
  section: SidebarSection;
  label: string;
  items: ReadonlyMap<string, NavItem>;
  renaming: boolean;
  activeId: string | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
  children: React.ReactNode;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
  onStartRename: () => void;
  onRename: (name: string | null) => void;
};

function EditorSection({
  section,
  label,
  items,
  renaming,
  activeId,
  canMoveUp,
  canMoveDown,
  children,
  onMove,
  onDelete,
  onStartRename,
  onRename,
}: SectionProps) {
  const t = useTranslations();
  const keys = section.items.filter((key) => items.has(key));
  const draggingSection = activeId?.startsWith(SECTION_KEY_PREFIX) ?? false;
  const dragging = activeId !== null && !draggingSection;
  const sortable = useSortable({ id: sectionDragId(section.id), disabled: { draggable: false, droppable: dragging } });
  const droppable = useDroppable({
    id: sectionDragId(section.id) + DROP_SUFFIX,
    disabled: draggingSection || (activeId !== null && keys.includes(activeId)),
  });
  const highlighted = dragging && (droppable.isOver || keys.some((key) => key === droppable.over?.id));

  return (
    <section
      ref={sortable.setNodeRef}
      aria-label={label}
      className={cn(
        "rounded-lg border bg-card transition-colors",
        sortable.isDragging && "opacity-50",
        highlighted && "border-primary ring-1 ring-primary",
      )}
      data-customize-section={label}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
    >
      <ItemActions
        label={t("SidebarCustomize.sectionActions", { section: label })}
        menu={
          <>
            <DropdownMenuItem onSelect={onStartRename}>{t("SidebarCustomize.rename")}</DropdownMenuItem>

            <DropdownMenuItem disabled={!canMoveUp} onSelect={() => onMove(-1)}>
              {t("SidebarCustomize.moveUp")}
            </DropdownMenuItem>

            <DropdownMenuItem disabled={!canMoveDown} onSelect={() => onMove(1)}>
              {t("SidebarCustomize.moveDown")}
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              {t("SidebarCustomize.deleteSection")}
            </DropdownMenuItem>
          </>
        }
      >
        <div className="flex min-h-10 items-center gap-1 border-b px-1.5 py-1">
          <DragHandle
            attributes={sortable.attributes}
            label={t("SidebarCustomize.dragSection", { section: label })}
            listeners={sortable.listeners}
            setActivatorNodeRef={sortable.setActivatorNodeRef}
          />

          {renaming ? (
            <SectionNameInput initial={label} onDone={onRename} />
          ) : (
            <button
              className={cn(
                "min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left text-sm font-medium hover:bg-accent",
                FOCUS_EDGE_CLASS,
              )}
              type="button"
              onClick={onStartRename}
            >
              {label}
            </button>
          )}

          <ItemActionsTrigger
            modal={false}
            tooltip={false}
            trigger={<Button size="icon-xs" type="button" variant="ghost" />}
          />
        </div>
      </ItemActions>

      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        <ul ref={droppable.setNodeRef} className="flex min-h-10 flex-col py-1">
          {keys.length === 0 && (
            <li className="px-3 py-2 text-xs text-muted-foreground">{t("SidebarCustomize.emptySection")}</li>
          )}

          {children}
        </ul>
      </SortableContext>
    </section>
  );
}

type ItemProps = {
  item: NavItem;
  droppable: boolean;
  resolved: ResolvedSidebar;
  targets: MoveTarget[];
  isShown: (item: string) => boolean;
  onChange: (next: ResolvedSidebar) => void;
  onNewSection: (item: string) => void;
};

function EditorItem({ item, droppable, resolved, targets, isShown, onChange, onNewSection }: ItemProps) {
  const t = useTranslations();
  const sortable = useSortable({ id: item.key, disabled: { draggable: false, droppable: !droppable } });
  const hidden = resolved.hidden.has(item.key);

  return (
    <ItemActions
      label={t("SidebarCustomize.itemActions", { item: item.title })}
      menu={
        <SidebarItemMenuItems
          isShown={isShown}
          itemKey={item.key}
          resolved={resolved}
          targets={targets}
          onChange={onChange}
          onNewSection={onNewSection}
        />
      }
    >
      <li
        ref={sortable.setNodeRef}
        className={cn("flex items-center gap-1 px-1.5 py-0.5 text-sm", sortable.isDragging && "opacity-50")}
        data-customize-item={item.key}
        style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      >
        <DragHandle
          attributes={sortable.attributes}
          label={t("SidebarCustomize.dragItem", { item: item.title })}
          listeners={sortable.listeners}
          setActivatorNodeRef={sortable.setActivatorNodeRef}
        />

        <Icon className={cn("size-4 shrink-0 text-muted-foreground", hidden && "opacity-50")} icon={item.icon} />

        <span className={cn("min-w-0 flex-1 truncate", hidden && "text-muted-foreground")}>{item.title}</span>

        <Switch
          aria-label={t("SidebarCustomize.show", { item: item.title })}
          checked={!hidden}
          onCheckedChange={(checked) => onChange(setSidebarItemHidden(resolved, item.key, !checked))}
        />

        <ItemActionsTrigger
          className="touch-input:ml-1"
          modal={false}
          tooltip={false}
          trigger={<Button size="icon-xs" type="button" variant="ghost" />}
        />
      </li>
    </ItemActions>
  );
}

function SectionNameInput({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const t = useTranslations();
  const [value, setValue] = useState(initial);
  const [done, setDone] = useState(false);
  const finish = (commit: boolean) => {
    if (done) return;
    setDone(true);
    onDone(commit ? value : null);
  };
  return (
    <Input
      autoFocus
      aria-label={t("SidebarCustomize.sectionName")}
      className="h-7 min-w-0 flex-1"
      maxLength={SIDEBAR_SECTION_NAME_MAX}
      value={value}
      onBlur={() => finish(true)}
      onChange={(event) => setValue(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(event.key === "Enter");
        }
      }}
    />
  );
}
