"use client";

import { useEffect, useId, useRef, useState, type FocusEvent, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FOCUS_FRAME_CLASS, FOCUS_LINE_CLASS, FOCUS_OPENER_CLASS } from "@/components/ui/focus-line";
import { focusLost } from "@/components/ui/late-focus";
import { cn } from "@/core/utils/cn";

import { Editor } from "./editor";

const EDITOR_MENU = "[data-editor-menu]";
const INTERACTIVE_CONTENT = "a[href], button, input, [role='checkbox']";

type DocumentNode = { type?: string; content?: DocumentNode[] };

function isEmptyDocument(data: object | undefined) {
  const blocks = (data as DocumentNode | undefined)?.content ?? [];
  return blocks.every((block) => block.type === "paragraph" && !block.content?.length);
}

export function FormattedTextField({
  data,
  label,
  invalid = false,
  describedBy,
  readOnly = false,
  flush = false,
  onChange,
}: {
  data?: object;
  label: string;
  invalid?: boolean;
  describedBy?: string;
  readOnly?: boolean;
  flush?: boolean;
  onChange?: (data: object) => void;
}) {
  const t = useTranslations();
  const contentId = useId();
  const [editing, setEditing] = useState(flush);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const isEditing = editing && !readOnly;
  const collapsed = !isEditing && !expanded;
  const showPrompt = !readOnly && !isEditing && isEmptyDocument(data);

  useEffect(() => {
    const area = areaRef.current;
    if (!area || !collapsed) return;
    const measure = () => {
      const content = area.querySelector<HTMLElement>("[data-editor-content]");
      setOverflowing(content ? content.scrollHeight > content.clientHeight + 1 : false);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    const content = area.querySelector<HTMLElement>("[data-editor-content]");
    if (content) observer.observe(content);
    if (content?.firstElementChild) observer.observe(content.firstElementChild);
    return () => observer.disconnect();
  }, [collapsed, data]);

  useEffect(() => {
    if (!editing) return;
    const finishOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || rootRef.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest(EDITOR_MENU)) return;
      setEditing(false);
    };
    const finishOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(event.target instanceof Node) || !rootRef.current?.contains(event.target)) return;
      if (document.querySelector(`${EDITOR_MENU}[data-state="open"]`)) return;
      event.preventDefault();
      event.stopPropagation();
      setEditing(false);
      requestAnimationFrame(() => editButtonRef.current?.focus());
    };
    document.addEventListener("pointerdown", finishOutside);
    window.addEventListener("keydown", finishOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", finishOutside);
      window.removeEventListener("keydown", finishOnEscape, true);
    };
  }, [editing]);

  useEffect(() => {
    if (!editing || !readOnly) return;
    const finishElsewhere = () => {
      const root = rootRef.current;
      if (!focusLost(root) && !root?.contains(document.activeElement)) setEditing(false);
    };
    document.addEventListener("focusin", finishElsewhere, true);
    return () => {
      requestAnimationFrame(() => document.removeEventListener("focusin", finishElsewhere, true));
    };
  }, [editing, readOnly]);

  const finishOnBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (!isEditing || !next || event.currentTarget.contains(next) || next.closest(EDITOR_MENU)) return;
    setEditing(false);
  };

  const startEditingOnClick = (event: MouseEvent<HTMLDivElement>) => {
    if (readOnly || isEditing) return;
    const interactive = event.target instanceof Element ? event.target.closest(INTERACTIVE_CONTENT) : null;
    if (interactive && event.currentTarget.contains(interactive)) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
    setEditing(true);
  };

  return (
    <div
      ref={rootRef}
      data-formatted-text-field
      className="min-w-0 space-y-1"
      data-state={isEditing ? "editing" : "display"}
      onBlur={finishOnBlur}
    >
      <div
        ref={areaRef}
        data-formatted-text-area
        className={cn(
          "relative px-3 py-1.5 text-sm text-foreground",
          !flush && [
            "rounded-md border border-input bg-input-background shadow-xs",
            FOCUS_FRAME_CLASS,
            FOCUS_OPENER_CLASS,
            invalid && "border-destructive",
            !readOnly && !isEditing && "cursor-text",
          ],
        )}
        id={contentId}
        role="presentation"
        onClick={startEditingOnClick}
        onFocusCapture={(event) => {
          if (collapsed && overflowing && event.target.closest("[data-editor-content]")) setExpanded(true);
        }}
      >
        <Editor
          inline
          toolbar
          autoFocus={isEditing}
          contentClassName={cn(
            "min-h-18 wrap-anywhere",
            collapsed && "max-h-24 overflow-hidden print:max-h-none print:overflow-visible",
            collapsed && overflowing && "mask-b-from-75% mask-b-to-100% print:mask-none",
            showPrompt && "hidden",
          )}
          data={data}
          describedBy={isEditing ? describedBy : undefined}
          invalid={isEditing && invalid}
          label={label}
          readOnly={!isEditing}
          toolbarClassName="-mx-3 -mt-1.5 mb-1.5"
          onChange={onChange}
          onToolbarActivate={readOnly ? undefined : () => setEditing(true)}
        />

        {showPrompt && (
          <p className="min-h-18 py-0.5 text-sm text-muted-foreground print:invisible">
            {t("RecordModel.addValue", { field: label })}
          </p>
        )}

        {!readOnly && !isEditing && (
          <button
            ref={editButtonRef}
            data-edit-trigger
            data-opener
            aria-describedby={describedBy}
            aria-label={t("RecordModel.editValue", { field: label })}
            className="sr-only"
            data-invalid={invalid || undefined}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setEditing(true);
            }}
          />
        )}
      </div>

      {!isEditing && (overflowing || expanded) && (
        <Button
          aria-controls={contentId}
          aria-expanded={expanded}
          className={cn(
            "gap-1 px-0 font-normal text-muted-foreground has-[>svg]:px-0 aria-expanded:[&_svg]:rotate-180 print:hidden",
            FOCUS_LINE_CLASS,
          )}
          size="xs"
          type="button"
          variant="ghost"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t("Common.actions.showLess") : t("Common.actions.showMore")}

          <ChevronDown aria-hidden className="size-3" />
        </Button>
      )}
    </div>
  );
}
