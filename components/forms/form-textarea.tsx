"use client";

import type { ComponentProps, ReactNode } from "react";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";

import { Textarea, TEXTAREA_CLASS_NAME } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { FOCUS_LINE_CLASS } from "@/components/ui/focus-line";
import { FormLabel } from "./form-label";
import { cn } from "@/core/utils/cn";

import { fieldDescribedBy } from "./field-ids";
import { FLUSH_CONTROL_CLASS } from "./flush-control";
import { useAppForm } from "./form-context";
import { FormFieldNotes } from "./form-field-notes";
import { useFormFieldErrors, useResolvedFieldLabel, useTextFieldLock } from "./use-form-field";

type Props = Omit<ComponentProps<"textarea">, "value" | "onChange" | "id" | "disabled" | "readOnly"> & {
  id: string;
  inputId?: string;
  label?: string | null;
  error?: string;
  required?: boolean;
  className?: string;
  containerClassName?: string;
  disabled?: boolean;
  readOnly?: boolean;
  collapsible?: boolean;
  endContent?: ReactNode;
  ariaLabel?: string;
  flush?: boolean;
};

export const FormTextarea = observer(
  ({
    id,
    inputId,
    label,
    error,
    required,
    className,
    containerClassName,
    disabled,
    readOnly,
    collapsible = false,
    endContent,
    ariaLabel,
    flush = false,
    ...props
  }: Props) => {
    const t = useTranslations();
    const store = useAppForm();
    const resolvedLabel = useResolvedFieldLabel(id, label);
    const value = (store?.getValue(id) as string | undefined) ?? "";
    const { hasError, message } = useFormFieldErrors(id, error);
    const { isDisabled, isLocked, isReadOnly } = useTextFieldLock({ disabled, readOnly });
    const domId = inputId ?? id;
    const [expanded, setExpanded] = useState(false);
    const [editing, setEditing] = useState(false);
    const [overflowing, setOverflowing] = useState(false);
    const measured = useRef<HTMLSpanElement>(null);
    const control = useRef<HTMLTextAreaElement>(null);
    const preview = useRef<HTMLButtonElement>(null);
    const returnFocus = useRef(false);
    const isEditing = editing && !isDisabled;
    const showPreview = collapsible && overflowing && !isEditing && !expanded && !hasError;

    useEffect(() => {
      if (!collapsible || !measured.current) return;
      const element = measured.current;
      const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 1);
      measure();
      if (typeof ResizeObserver === "undefined") return;
      const resize = new ResizeObserver(measure);
      resize.observe(element);
      return () => resize.disconnect();
    }, [collapsible, value]);

    useLayoutEffect(() => {
      if (isEditing) control.current?.focus();
      else if (returnFocus.current) {
        returnFocus.current = false;
        (preview.current ?? control.current)?.focus();
      }
    }, [isEditing]);

    return (
      <div
        className={cn("min-w-0 space-y-1.5", containerClassName)}
        data-collapsible-text-field={collapsible || undefined}
      >
        {resolvedLabel && (
          <FormLabel htmlFor={domId} invalid={hasError}>
            {resolvedLabel}

            {required ? <span className="text-destructive"> *</span> : null}
          </FormLabel>
        )}

        <div className="relative min-w-0">
          {collapsible && (
            <div
              aria-hidden
              inert
              className={cn(
                "pointer-events-none absolute inset-x-0 top-0 -z-10 border border-transparent px-3 py-1.5 text-base leading-5 opacity-0 md:text-sm",
                "print:static print:min-h-9 print:rounded-md print:border-input print:opacity-100",
                endContent && "pr-14",
              )}
            >
              <span ref={measured} className="line-clamp-4 whitespace-pre-wrap wrap-anywhere print:line-clamp-none">
                {value || "\u00a0"}
              </span>
            </div>
          )}

          {showPreview ? (
            <button
              ref={preview}
              aria-label={t("RecordModel.editValue", {
                field: ariaLabel ?? resolvedLabel ?? id,
              })}
              className={cn(
                TEXTAREA_CLASS_NAME,
                "min-h-9 cursor-text py-1.5 text-left leading-5 print:hidden",
                flush && FLUSH_CONTROL_CLASS,
                endContent && "pr-14",
                className,
              )}
              disabled={isDisabled || isReadOnly}
              id={domId}
              type="button"
              onClick={() => setEditing(true)}
            >
              <span className="line-clamp-4 whitespace-pre-wrap wrap-anywhere">{value}</span>
            </button>
          ) : (
            <Textarea
              ref={control}
              aria-describedby={fieldDescribedBy(domId, message)}
              aria-invalid={hasError}
              aria-label={ariaLabel}
              className={cn(
                collapsible &&
                  "min-h-9 max-h-80 resize-none overflow-y-auto py-1.5 leading-5 wrap-anywhere print:hidden",
                flush && FLUSH_CONTROL_CLASS,
                endContent && "pr-14",
                className,
              )}
              disabled={isDisabled}
              id={domId}
              readOnly={isReadOnly}
              required={required}
              value={value}
              onChange={(event) => store?.onChange(id, event.target.value)}
              {...props}
              onBlur={(event) => {
                setEditing(false);
                props.onBlur?.(event);
              }}
              onFocus={(event) => {
                if (collapsible && !isLocked) setEditing(true);
                props.onFocus?.(event);
              }}
              onKeyDownCapture={(event) => {
                if (isEditing && overflowing && event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  returnFocus.current = true;
                  setEditing(false);
                }
                props.onKeyDownCapture?.(event);
              }}
            />
          )}

          {endContent && <div className="absolute right-1.5 top-1.5 flex items-center">{endContent}</div>}
        </div>

        {collapsible && !isEditing && overflowing && (
          <Button
            aria-controls={domId}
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

        <FormFieldNotes domId={domId} error={message} inset={flush} />
      </div>
    );
  },
);
