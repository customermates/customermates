"use client";

import type { Editor } from "@tiptap/react";

import { Check, Link, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useContext, useEffect, useId, useRef, useState } from "react";

import { fieldDescribedBy } from "@/components/forms/field-ids";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/core/utils/cn";

import { EditorLinkPickerContext, insertEditorLink } from "./editor-link-picker";

type Props = {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  normalizeUrl?: (url: string) => string | null;
  disabled?: boolean;
};

export function LinkPopover({ editor, open, onOpenChange, normalizeUrl, disabled = false }: Props) {
  const t = useTranslations();
  const [url, setUrl] = useState("");
  const [isFinished, setIsFinished] = useState(false);
  const LinkPicker = useContext(EditorLinkPickerContext);
  const urlInputRef = useRef<HTMLInputElement>(null);

  const isActive = editor.isActive("link");
  const normalizedUrl = url.trim() ? (normalizeUrl?.(url) ?? (normalizeUrl ? null : url.trim())) : "";
  const canSet = normalizedUrl !== null && normalizedUrl !== "";
  const urlId = useId();
  const error = isFinished && normalizedUrl === null ? t("Common.errors.invalidUrl") : undefined;

  useEffect(() => {
    if (open) {
      const previousUrl = (editor.getAttributes("link").href as string) || "";
      setUrl(previousUrl);
      setIsFinished(false);
    }
  }, [open, editor]);

  function setLink() {
    if (disabled || normalizedUrl === null || !editor.isEditable) return;
    if (normalizedUrl === "") editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: normalizedUrl }).run();

    onOpenChange(false);
  }

  function removeLink() {
    if (disabled || !editor.isEditable) return;
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onOpenChange(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      setIsFinished(true);
      setLink();
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          aria-label={t("Editor.link")}
          className={cn(isActive && "bg-accent text-accent-foreground")}
          disabled={disabled}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Link />
        </Button>
      </PopoverTrigger>

      <PopoverContent
        data-editor-menu
        align="start"
        className="w-80 p-2"
        onOpenAutoFocus={() => urlInputRef.current?.focus()}
      >
        <div className="space-y-1.5">
          <div className="flex w-full items-center gap-1">
            <Input
              ref={urlInputRef}
              autoFocus
              aria-describedby={fieldDescribedBy(urlId, error)}
              aria-invalid={Boolean(error)}
              disabled={disabled}
              id={urlId}
              placeholder={t("Editor.urlPlaceholder")}
              type="url"
              value={url}
              onBlur={() => setIsFinished(true)}
              onChange={(e) => {
                setUrl(e.target.value);
                setIsFinished(false);
              }}
              onKeyDown={handleKeyDown}
            />

            <Button
              aria-label={t("Editor.confirm")}
              disabled={disabled || !canSet}
              size="icon-sm"
              type="button"
              variant="default"
              onClick={setLink}
            >
              <Check />
            </Button>

            {isActive && (
              <Button
                aria-label={t("Editor.removeLink")}
                disabled={disabled}
                size="icon-sm"
                type="button"
                variant="destructive"
                onClick={removeLink}
              >
                <Trash2 />
              </Button>
            )}
          </div>

          <FormFieldNotes domId={urlId} error={error} />
        </div>

        {LinkPicker && open && !disabled && (
          <div className="mt-2 border-t border-border pt-2">
            <LinkPicker
              onSelect={({ href, title }) => {
                insertEditorLink(editor, { href, title });
                onOpenChange(false);
              }}
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
