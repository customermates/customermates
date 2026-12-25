"use client";

import type { LucideIcon } from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { Bell, Filter, ListPlus, Pencil, Search, Webhook, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { MateIcon } from "@/components/mate/mate-icon";
import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { Input } from "@/components/ui/input";
import { cn } from "@/core/utils/cn";

export const AUTOMATION_PALETTE_KINDS = [
  "condition",
  "setField",
  "createRecord",
  "notify",
  "callWebhook",
  "agent",
] as const;
export type AutomationPaletteKind = (typeof AUTOMATION_PALETTE_KINDS)[number];

type Group = "condition" | "record" | "people" | "integrations" | "agent";

export const AUTOMATION_PALETTE_ITEMS: Record<AutomationPaletteKind, { group: Group; icon: LucideIcon }> = {
  condition: { group: "condition", icon: Filter },
  setField: { group: "record", icon: Pencil },
  createRecord: { group: "record", icon: ListPlus },
  notify: { group: "people", icon: Bell },
  callWebhook: { group: "integrations", icon: Webhook },
  agent: { group: "agent", icon: MateIcon },
};

const GROUP_ORDER: Group[] = ["condition", "record", "people", "integrations", "agent"];

type Translate = ReturnType<typeof useTranslations>;

export function automationPaletteItemText(t: Translate, kind: AutomationPaletteKind): { title: string; hint: string } {
  switch (kind) {
    case "condition":
      return { title: t("Automations.palette.condition.title"), hint: t("Automations.palette.condition.hint") };
    case "setField":
      return { title: t("Automations.palette.setField.title"), hint: t("Automations.palette.setField.hint") };
    case "createRecord":
      return { title: t("Automations.palette.createRecord.title"), hint: t("Automations.palette.createRecord.hint") };
    case "notify":
      return { title: t("Automations.palette.notify.title"), hint: t("Automations.palette.notify.hint") };
    case "callWebhook":
      return { title: t("Automations.palette.callWebhook.title"), hint: t("Automations.palette.callWebhook.hint") };
    case "agent":
      return { title: t("Automations.palette.agent.title"), hint: t("Automations.palette.agent.hint") };
  }
}

function groupLabel(t: Translate, group: Group): string {
  switch (group) {
    case "condition":
      return t("Automations.palette.groups.condition");
    case "record":
      return t("Automations.palette.groups.record");
    case "people":
      return t("Automations.palette.groups.people");
    case "integrations":
      return t("Automations.palette.groups.integrations");
    case "agent":
      return t("Automations.palette.groups.agent");
  }
}

export type AutomationPaletteReasons = Partial<Record<AutomationPaletteKind, string>>;

type Props = {
  disabled: ReadonlySet<AutomationPaletteKind>;
  reasons?: AutomationPaletteReasons;
  onPick: (kind: AutomationPaletteKind) => void;
  onClose: () => void;
};

export function AutomationPalette({ disabled, reasons, onPick, onClose }: Props) {
  const t = useTranslations();
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const [query, setQuery] = useState("");
  const [reached, setReached] = useState<AutomationPaletteKind | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    root.addEventListener("keydown", closeOnEscape);
    return () => root.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    return GROUP_ORDER.map((group) => ({
      group,
      kinds: AUTOMATION_PALETTE_KINDS.filter((kind) => {
        if (AUTOMATION_PALETTE_ITEMS[kind].group !== group) return false;
        if (!term) return true;
        const text = automationPaletteItemText(t, kind);
        return `${text.title} ${text.hint}`.toLowerCase().includes(term);
      }),
    })).filter((entry) => entry.kinds.length > 0);
  }, [query, t]);

  const choices = groups.flatMap(({ kinds }) => kinds).filter((kind) => !disabled.has(kind));
  const active = reached && choices.includes(reached) ? reached : query.trim() ? choices[0] : undefined;
  const optionId = (kind: AutomationPaletteKind) => `${id}-${kind}`;

  function moveInList(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const at = active ? choices.indexOf(active) : -1;
    if (event.key === "Enter") {
      event.preventDefault();
      if (active) onPick(active);
      return;
    }
    const targets: Partial<Record<string, number>> = {
      ArrowDown: Math.min(at + 1, choices.length - 1),
      ArrowUp: Math.max(at - 1, 0),
      End: choices.length - 1,
      Home: 0,
    };
    const next = targets[event.key];
    if (next === undefined || !choices[next]) return;
    event.preventDefault();
    setReached(choices[next]);
    document.getElementById(optionId(choices[next]))?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div
      ref={rootRef}
      aria-label={t("Automations.palette.title")}
      className="flex flex-col gap-3 rounded-xl border bg-popover p-3 shadow-md"
      data-automation-palette=""
      data-local-escape=""
      role="group"
    >
      <div className="flex items-center gap-2">
        <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />

        <Input
          aria-activedescendant={active && optionId(active)}
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-expanded="true"
          aria-label={t("Automations.palette.search")}
          autoComplete="off"
          placeholder={t("Automations.palette.search")}
          role="combobox"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setReached(null);
          }}
          onKeyDown={moveInList}
        />

        <Button
          aria-label={t("Common.actions.close")}
          className="text-muted-foreground"
          size="icon-sm"
          type="button"
          variant="ghost"
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>

      {groups.length === 0 && <p className="text-sm text-muted-foreground">{t("Automations.palette.empty")}</p>}

      <div
        aria-label={t("Automations.palette.title")}
        className="grid gap-3 sm:grid-cols-2"
        id={`${id}-list`}
        role="listbox"
      >
        {groups.map(({ group, kinds }) => (
          <div key={group} aria-labelledby={`${id}-${group}-group`} className="flex flex-col gap-1" role="group">
            <p
              className="text-xs font-medium tracking-wide text-muted-foreground uppercase"
              id={`${id}-${group}-group`}
              role="presentation"
            >
              {groupLabel(t, group)}
            </p>

            {kinds.map((kind) => {
              const Icon = AUTOMATION_PALETTE_ITEMS[kind].icon;
              const text = automationPaletteItemText(t, kind);
              const reason = disabled.has(kind) ? reasons?.[kind] : undefined;
              return (
                <button
                  key={kind}
                  aria-selected={kind === active}
                  className={cn(
                    "flex items-start gap-2 rounded-md p-2 text-left text-sm transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50",
                    kind === active && "bg-selected forced-colors:outline-1 forced-colors:-outline-offset-1",
                    FOCUS_EDGE_CLASS,
                  )}
                  data-automation-palette-item={kind}
                  disabled={disabled.has(kind)}
                  id={optionId(kind)}
                  role="option"
                  type="button"
                  onClick={() => onPick(kind)}
                >
                  <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />

                  <span className="flex flex-col">
                    <span className="font-medium">{text.title}</span>

                    {reason ? (
                      <span className="text-xs text-muted-foreground" data-automation-palette-reason="">
                        {reason}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">{text.hint}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
