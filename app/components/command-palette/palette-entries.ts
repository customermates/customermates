import type { ShortcutId } from "@/components/keyboard/shortcut-registry";
import type { CommandActionId, CommandEnvironment, StaticCommandId } from "@/core/navigation/command-registry";
import type { RecordNavigation } from "@/features/records/record-navigation.schema";
import type { CommandCatalog } from "@/features/command-palette/command-catalog.schema";
import type { RecordFieldView, RecordRelationship } from "@/features/records/record-model.schema";
import type { PaletteLevel } from "@/app/components/command-palette/global-search-modal.store";
import type { CommandIcon } from "./command-icons";
import type { PaletteCandidate } from "./command-palette-search";

import { ArrowLeftRight, Layers, Link2, ListChecks, Plus, SquarePen, Trash2, UserRoundCheck } from "lucide-react";

import { commandAvailable, commandSynonyms, STATIC_COMMANDS, staticCommand } from "@/core/navigation/command-registry";
import { recordTypeIcon } from "@/components/records/record-type-icon";
import { CONNECT_INTENT_PARAM } from "@/core/navigation/connect-intent";
import { focusHref } from "@/components/focus/focus-href";
import { isRecordFieldWritable } from "@/features/records/record-input-value";
import { COMMAND_ICONS } from "./command-icons";

const COMMAND_SHORTCUTS: Partial<Record<StaticCommandId, ShortcutId>> = {
  "page.dashboard": "goDashboard",
  "page.inbox": "goInbox",
  "page.calendar": "goCalendar",
  "page.knowledgeBase": "goKnowledgeBase",
  "page.automations": "goRoutines",
  "page.configure": "goConfigure",
  "page.settings": "goSettings",
  "action.add": "add",
  "action.switchView": "switchView",
  "action.shortcuts": "shortcuts",
  "action.switchWorkspace": "goWorkspaces",
};

type PaletteRun =
  | { kind: "href"; href: string }
  | { kind: "action"; action: CommandActionId }
  | { kind: "create"; typeId: string }
  | { kind: "level"; level: PaletteLevel }
  | { kind: "deleteRecord" }
  | { kind: "switchWorkspace"; companyId: string };

export type PaletteEntry = PaletteCandidate & {
  icon: CommandIcon;
  subtitle?: string;
  shortcut?: ShortcutId;
  destructive?: boolean;
  run: PaletteRun;
};

export type PaletteTranslator = (key: string, values?: Record<string, string>) => string;

export type PaletteRecordContext = {
  typeId: string;
  title: string | null;
  fields: readonly RecordFieldView[];
  relationships: readonly RecordRelationship[];
  typeLabels: ReadonlyMap<string, string>;
  canDelete: boolean;
  canAssign: boolean;
};

export function staticEntries(t: PaletteTranslator, environment: CommandEnvironment): PaletteEntry[] {
  return STATIC_COMMANDS.filter((entry) => commandAvailable(entry, environment)).map((entry) => {
    const parent = entry.parentId ? staticCommand(entry.parentId) : undefined;
    const label = t(entry.labelKey);
    return {
      key: `cmd:${entry.id}`,
      kind: entry.kind,
      label,
      keywords: commandSynonyms(t, entry.id),
      icon: COMMAND_ICONS[entry.id],
      subtitle: parent ? t(parent.labelKey) : undefined,
      shortcut: COMMAND_SHORTCUTS[entry.id],
      run: staticRun(entry.target, label),
    };
  });
}

function staticRun(target: (typeof STATIC_COMMANDS)[number]["target"], label: string): PaletteRun {
  if ("action" in target) return { kind: "action", action: target.action };
  if ("level" in target) return { kind: "level", level: { kind: target.level, label } };
  if ("control" in target) return { kind: "href", href: focusHref({ kind: "control", id: target.control }) };
  return { kind: "href", href: target.href };
}

export function workspaceEntries(
  t: PaletteTranslator,
  navigation: RecordNavigation | null,
  catalog: CommandCatalog | null,
): PaletteEntry[] {
  const types = navigation?.types ?? [];
  const lists: PaletteEntry[] = types.map((type) => ({
    key: `list:${type.id}`,
    kind: "list",
    label: type.pluralLabel,
    keywords: [type.label],
    icon: recordTypeIcon(type.icon),
    run: { kind: "href", href: `/records/${type.id}` },
  }));
  const views: PaletteEntry[] = (catalog?.views ?? []).flatMap((view) => {
    const type = types.find((candidate) => candidate.id === view.typeId);
    if (!type) return [];
    return [
      {
        key: `view:${view.id}`,
        kind: "view",
        label: view.name,
        keywords: [],
        listKey: `list:${type.id}`,
        icon: Layers,
        subtitle: type.pluralLabel,
        run: { kind: "href", href: focusHref({ kind: "view", id: view.id, typeId: type.id }) },
      },
    ];
  });
  const fields: PaletteEntry[] = (catalog?.fields ?? []).flatMap((field) => {
    const type = types.find((candidate) => candidate.id === field.typeId);
    if (!type) return [];
    return [
      {
        key: `field:${field.id}`,
        kind: "field",
        label: field.label,
        keywords: [],
        icon: ListChecks,
        subtitle: t("CommandPalette.fieldOf", { list: type.pluralLabel }),
        run: { kind: "href", href: focusHref({ kind: "field", id: field.id, typeId: type.id }) },
      },
    ];
  });
  const createSynonyms = commandSynonyms(t, "action.add");
  const creates: PaletteEntry[] = types
    .filter((type) => type.canCreate)
    .map((type) => ({
      key: `create:${type.id}`,
      kind: "action",
      label: t("RecordModel.newRecord", { type: type.label }),
      keywords: [type.pluralLabel, ...createSynonyms],
      icon: Plus,
      run: { kind: "create", typeId: type.id },
    }));
  return [...lists, ...views, ...fields, ...creates];
}

export function workspaceSwitchEntries(
  t: PaletteTranslator,
  workspaces: readonly { companyId: string; name: string }[],
): PaletteEntry[] {
  return workspaces.map((workspace) => ({
    key: `workspace:${workspace.companyId}`,
    kind: "action",
    label: t("Workspaces.switchTo", { name: workspace.name }),
    keywords: [workspace.name],
    icon: ArrowLeftRight,
    run: { kind: "switchWorkspace", companyId: workspace.companyId },
  }));
}

export function recordEntries(t: PaletteTranslator, context: PaletteRecordContext | null): PaletteEntry[] {
  if (!context) return [];
  const changes: PaletteEntry[] = context.fields
    .filter(
      (field) =>
        isRecordFieldWritable(field) &&
        ((field.valueType === "select" && field.options.length > 0) ||
          field.valueType === "boolean" ||
          field.valueType === "member"),
    )
    .map((field) => {
      const label = t("CommandPalette.record.change", { field: field.label });
      return {
        key: `record:field:${field.id}`,
        kind: "action",
        contextual: true,
        label,
        keywords: [field.label],
        icon: SquarePen,
        run: { kind: "level", level: { kind: "field", fieldId: field.id, label } },
      };
    });
  const assignLabel = t("CommandPalette.record.assign");
  const assign: PaletteEntry[] = context.canAssign
    ? [
        {
          key: "record:assign",
          kind: "action",
          contextual: true,
          label: assignLabel,
          keywords: [t("RecordModel.assignedTo")],
          icon: UserRoundCheck,
          run: { kind: "level", level: { kind: "assign", label: assignLabel } },
        },
      ]
    : [];
  const links: PaletteEntry[] = context.relationships
    .filter((relationship) => !relationship.archived)
    .flatMap((relationship) =>
      (["outgoing", "incoming"] as const).flatMap((direction) => {
        const own = direction === "outgoing" ? relationship.sourceTypeId : relationship.targetTypeId;
        const other = direction === "outgoing" ? relationship.targetTypeId : relationship.sourceTypeId;
        const listLabel = context.typeLabels.get(other);
        if (own !== context.typeId || !listLabel) return [];
        const label = t("CommandPalette.record.addTo", { list: listLabel });
        return [
          {
            key: `record:link:${relationship.id}:${direction}`,
            kind: "action" as const,
            contextual: true,
            label,
            keywords: [direction === "outgoing" ? relationship.sourceLabel : relationship.targetLabel],
            icon: Link2,
            run: {
              kind: "level" as const,
              level: { kind: "link" as const, relationId: relationship.id, direction, label },
            },
          },
        ];
      }),
    );
  const deletion: PaletteEntry[] = context.canDelete
    ? [
        {
          key: "record:delete",
          kind: "action",
          contextual: true,
          label: context.title
            ? t("CommandPalette.record.deleteNamed", { name: context.title })
            : t("Common.actions.delete"),
          keywords: [t("Common.actions.delete")],
          icon: Trash2,
          destructive: true,
          run: { kind: "deleteRecord" },
        },
      ]
    : [];
  return [...changes, ...assign, ...links, ...deletion];
}

export function markConnectedEntries(entries: PaletteEntry[], connected: ReadonlySet<string>, note: string) {
  if (!connected.size) return entries;
  return entries.map((entry) => {
    if (entry.run.kind !== "href") return entry;
    const query = entry.run.href.split("?")[1] ?? "";
    const target = new URLSearchParams(query).get(CONNECT_INTENT_PARAM);
    if (!target || !connected.has(target)) return entry;
    return { ...entry, subtitle: entry.subtitle ? `${entry.subtitle} · ${note}` : note };
  });
}
