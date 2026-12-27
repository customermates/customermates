"use client";

import type { AutomationCanvasActions } from "./automation-canvas-types";
import type { AutomationPaletteKind } from "@/components/automations/automation-palette";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  AUTOMATION_PALETTE_ITEMS,
  AutomationPalette,
  automationPaletteItemText,
} from "@/components/automations/automation-palette";
import { Button } from "@/components/ui/button";
import { FOCUS_EDGE_CLASS } from "@/components/ui/focus-line";
import { focusOverlaySearch } from "@/components/ui/overlay-focus-target";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/core/utils/cn";
import { useIsMobile } from "@/hooks/use-is-mobile";

export const AUTOMATION_QUICK_STEP_KINDS: readonly AutomationPaletteKind[] = [
  "agent",
  "condition",
  "setField",
  "createRecord",
  "notify",
];

const QUICK_ITEM_CLASS = cn(
  "nodrag nopan flex min-w-0 items-center gap-2 rounded-lg border bg-card px-2 py-1.5 text-start text-xs font-medium transition-colors hover:bg-card-hover disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS_EDGE_CLASS,
);

export function AutomationAddStep({
  index,
  after,
  actions,
  variant,
  quick = false,
}: {
  index: number;
  after?: string;
  actions: AutomationCanvasActions;
  variant: "edge" | "node";
  quick?: boolean;
}) {
  const t = useTranslations();
  const isMobile = useIsMobile();
  const { palette } = actions;
  if (!palette || !actions.editable) return null;
  const open = actions.paletteAt === index;

  let opener;
  if (variant === "edge") {
    opener = (
      <PopoverTrigger asChild>
        <Button
          aria-label={after ? t("Automations.canvas.addAfter", { step: after }) : t("Automations.canvas.addStep")}
          className={cn(
            "nodrag nopan rounded-full bg-background shadow-xs hover:bg-background-hover",
            !open && "opacity-80 hover:opacity-100",
            open && "border-ring/60",
          )}
          data-automation-add={index}
          size="icon-xs"
          type="button"
          variant="secondary"
          onClick={(event) => event.stopPropagation()}
        >
          <Plus aria-hidden="true" className="size-3" />
        </Button>
      </PopoverTrigger>
    );
  } else if (quick) {
    opener = (
      <PopoverAnchor asChild>
        <div
          className="flex w-96 max-w-full flex-col gap-2 rounded-xl border bg-card p-3 shadow-sm"
          data-automation-quick-steps=""
        >
          <p className="px-0.5 text-xs font-medium text-muted-foreground">{t("Automations.canvas.then")}</p>

          <div className="grid grid-cols-2 gap-1.5">
            {AUTOMATION_QUICK_STEP_KINDS.map((kind) => {
              const Icon = AUTOMATION_PALETTE_ITEMS[kind].icon;
              return (
                <button
                  key={kind}
                  className={cn(QUICK_ITEM_CLASS, kind === "agent" && "border-info/30 bg-info/5")}
                  data-automation-quick-step={kind}
                  disabled={palette.disabled.has(kind)}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    actions.onPick(index, kind);
                  }}
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-background">
                    <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  </span>

                  <span className="truncate">{automationPaletteItemText(t, kind).title}</span>
                </button>
              );
            })}

            <PopoverTrigger asChild>
              <button
                className={QUICK_ITEM_CLASS}
                data-automation-add={index}
                type="button"
                onClick={(event) => event.stopPropagation()}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-background">
                  <Plus aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </span>

                <span className="truncate">{t("Automations.canvas.moreSteps")}</span>
              </button>
            </PopoverTrigger>
          </div>
        </div>
      </PopoverAnchor>
    );
  } else {
    opener = (
      <PopoverTrigger asChild>
        <button
          className={cn(
            "nodrag nopan flex h-10 w-72 max-w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-card/60 text-sm text-muted-foreground hover:bg-card hover:text-foreground",
            open && "border-ring/60 bg-card text-foreground",
            FOCUS_EDGE_CLASS,
          )}
          data-automation-add={index}
          type="button"
          onClick={(event) => event.stopPropagation()}
        >
          <Plus aria-hidden="true" className="size-4" />

          {t("Automations.canvas.addStep")}
        </button>
      </PopoverTrigger>
    );
  }

  return (
    <Popover open={open} onOpenChange={(next) => actions.onOpenPalette(next ? index : null)}>
      {opener}

      <PopoverContent
        align="center"
        aria-label={t("Automations.palette.title")}
        className="max-h-(--radix-popover-content-available-height) w-136 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain border-0 bg-transparent p-0 shadow-none"
        side={isMobile ? "bottom" : "right"}
        sideOffset={isMobile ? 8 : 14}
        onClick={(event) => event.stopPropagation()}
        onOpenAutoFocus={focusOverlaySearch}
      >
        <AutomationPalette
          disabled={palette.disabled}
          reasons={palette.reasons}
          onClose={() => actions.onOpenPalette(null)}
          onPick={(kind) => actions.onPick(index, kind)}
        />
      </PopoverContent>
    </Popover>
  );
}
