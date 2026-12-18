"use client";

import type { Editor } from "@tiptap/react";
import type { EditorAnchorRect } from "./use-editor-anchor";

import { Bold, Italic, Strikethrough, Code, Heading1, Heading2, Heading3, Underline } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { cn } from "@/core/utils/cn";

import { EditorFloatingMenu } from "./editor-floating-menu";
import { LinkPopover } from "./link-popover";

type Props = {
  editor: Editor;
  anchorRect: EditorAnchorRect | null;
  onClose: () => void;
};

type FormatAction = {
  icon: React.ComponentType<{ className?: string }>;
  isActive: () => boolean;
  onClick: () => void;
  label: string;
};

export function BubbleMenu({ editor, anchorRect, onClose }: Props) {
  const t = useTranslations();
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);

  const actions: FormatAction[] = [
    {
      icon: Heading1,
      label: t("Editor.heading1"),
      isActive: () => editor.isActive("heading", { level: 1 }),
      onClick: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      icon: Heading2,
      label: t("Editor.heading2"),
      isActive: () => editor.isActive("heading", { level: 2 }),
      onClick: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      icon: Heading3,
      label: t("Editor.heading3"),
      isActive: () => editor.isActive("heading", { level: 3 }),
      onClick: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      icon: Bold,
      label: t("Editor.bold"),
      isActive: () => editor.isActive("bold"),
      onClick: () => editor.chain().focus().toggleBold().run(),
    },
    {
      icon: Italic,
      label: t("Editor.italic"),
      isActive: () => editor.isActive("italic"),
      onClick: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      icon: Underline,
      label: t("Editor.underline"),
      isActive: () => editor.isActive("underline"),
      onClick: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      icon: Strikethrough,
      label: t("Editor.strikethrough"),
      isActive: () => editor.isActive("strike"),
      onClick: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      icon: Code,
      label: t("Editor.code"),
      isActive: () => editor.isActive("code"),
      onClick: () => editor.chain().focus().toggleCode().run(),
    },
  ];

  return (
    <EditorFloatingMenu
      align="center"
      anchorRect={anchorRect}
      className="flex items-center gap-0.5"
      editorDom={editor.view.dom}
      onClose={onClose}
      onRestoreFocus={() => editor.view.focus()}
    >
      {actions.map((action) => (
        <Button
          key={action.label}
          aria-label={action.label}
          aria-pressed={action.isActive()}
          className={cn(action.isActive() && "bg-accent text-accent-foreground")}
          size="icon-sm"
          type="button"
          variant="ghost"
          onClick={(event) => {
            if (event.detail === 0 && editor.isEditable) action.onClick();
          }}
          onMouseDown={(event) => {
            if (event.button !== 0 || !editor.isEditable) return;
            event.preventDefault();
            event.stopPropagation();
            action.onClick();
          }}
        >
          <action.icon />
        </Button>
      ))}

      <LinkPopover editor={editor} open={linkPopoverOpen} onOpenChange={setLinkPopoverOpen} />
    </EditorFloatingMenu>
  );
}
