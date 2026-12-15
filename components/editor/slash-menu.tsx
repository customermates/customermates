"use client";

import type { Editor } from "@tiptap/react";
import type { EditorAnchorRect } from "./use-editor-anchor";

import {
  CheckCircle,
  Check,
  List,
  ListOrdered,
  FileText,
  Link as LinkIcon,
  Minus,
  Quote,
  SquareCode,
  Heading1,
  Heading2,
  Heading3,
  Table as TableIcon,
  Image as ImageIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useContext, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { cn } from "@/core/utils/cn";

import { EditorFloatingMenu } from "./editor-floating-menu";
import { EditorLinkPickerContext, insertEditorLink } from "./editor-link-picker";
import { removeSlashTrigger } from "./slash-trigger";

type UrlCommandKey = "image" | "link";

type SlashCommand = {
  key: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
};

type Props = {
  editor: Editor;
  anchorRect: EditorAnchorRect | null;
  triggerPosition?: number | null;
  onClose: () => void;
};

export function SlashMenu({ editor, anchorRect, triggerPosition = null, onClose }: Props) {
  const t = useTranslations();
  const [urlCommand, setUrlCommand] = useState<UrlCommandKey | null>(null);
  const [url, setUrl] = useState("");
  const LinkPicker = useContext(EditorLinkPickerContext);

  const trimmedUrl = url.trim();

  function applyUrlCommand() {
    if (!trimmedUrl || !editor.isEditable) return;

    removeSlashTrigger(editor, triggerPosition);
    const chain = editor.chain().focus();

    if (urlCommand === "image") chain.setImage({ src: trimmedUrl }).run();
    else if (editor.state.selection.empty) {
      chain
        .insertContent({
          type: "text",
          text: trimmedUrl,
          marks: [{ type: "link", attrs: { href: trimmedUrl } }],
        })
        .run();
    } else chain.extendMarkRange("link").setLink({ href: trimmedUrl }).run();

    onClose();
  }

  const commands = useMemo((): SlashCommand[] => {
    const chain = () => {
      removeSlashTrigger(editor, triggerPosition);
      return editor.chain().focus();
    };

    return [
      {
        key: "heading1",
        title: t("Editor.heading1"),
        icon: Heading1,
        run: () => chain().toggleHeading({ level: 1 }).run(),
      },
      {
        key: "heading2",
        title: t("Editor.heading2"),
        icon: Heading2,
        run: () => chain().toggleHeading({ level: 2 }).run(),
      },
      {
        key: "heading3",
        title: t("Editor.heading3"),
        icon: Heading3,
        run: () => chain().toggleHeading({ level: 3 }).run(),
      },
      {
        key: "normalText",
        title: t("Editor.normalText"),
        icon: FileText,
        run: () => chain().setParagraph().run(),
      },
      {
        key: "bulletList",
        title: t("Editor.bulletList"),
        icon: List,
        run: () => chain().toggleBulletList().run(),
      },
      {
        key: "numberedList",
        title: t("Editor.numberedList"),
        icon: ListOrdered,
        run: () => chain().toggleOrderedList().run(),
      },
      {
        key: "taskList",
        title: t("Editor.taskList"),
        icon: CheckCircle,
        run: () => chain().toggleTaskList().run(),
      },
      {
        key: "blockQuote",
        title: t("Editor.blockQuote"),
        icon: Quote,
        run: () => chain().toggleBlockquote().run(),
      },
      {
        key: "codeBlock",
        title: t("Editor.codeBlock"),
        icon: SquareCode,
        run: () => chain().toggleCodeBlock().run(),
      },
      {
        key: "divider",
        title: t("Editor.divider"),
        icon: Minus,
        run: () => chain().setHorizontalRule().run(),
      },
      {
        key: "table",
        title: t("Editor.table"),
        icon: TableIcon,
        run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      },
      {
        key: "image",
        title: t("Editor.image"),
        icon: ImageIcon,
        run: () => setUrlCommand("image"),
      },
      {
        key: "link",
        title: t("Editor.link"),
        icon: LinkIcon,
        run: () => setUrlCommand("link"),
      },
    ];
  }, [editor, t, triggerPosition]);

  return (
    <EditorFloatingMenu
      anchorRect={anchorRect}
      className={cn("w-72 p-0", urlCommand ? "overflow-y-auto" : "overflow-hidden")}
      editorDom={editor.view.dom}
      side="bottom"
      onClose={onClose}
      onEscapeKeyDown={(event) => {
        if (!urlCommand) return;

        event.preventDefault();
        setUrlCommand(null);
        setUrl("");
      }}
      onRestoreFocus={() => editor.view.focus()}
    >
      {urlCommand ? (
        <div className="w-full p-2">
          <div className="flex items-center gap-1">
            <Input
              autoFocus
              placeholder={urlCommand === "image" ? t("Editor.imageUrlPrompt") : t("Editor.urlPlaceholder")}
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applyUrlCommand();
                }

                if (event.key === "Escape") {
                  event.preventDefault();
                  setUrlCommand(null);
                  setUrl("");
                }
              }}
            />

            <Button
              aria-label={t("Editor.confirm")}
              disabled={!trimmedUrl}
              size="icon-sm"
              type="button"
              variant="default"
              onClick={applyUrlCommand}
            >
              <Check />
            </Button>
          </div>

          {urlCommand === "link" && LinkPicker && (
            <div className="mt-2 border-t border-border pt-2">
              <LinkPicker
                onSelect={(link) => {
                  removeSlashTrigger(editor, triggerPosition);
                  insertEditorLink(editor, link);
                  onClose();
                }}
              />
            </div>
          )}
        </div>
      ) : (
        <Command>
          <CommandInput autoFocus placeholder={t("Editor.placeholder")} />

          <CommandList>
            <CommandEmpty>{t("Editor.noResults")}</CommandEmpty>

            <CommandGroup>
              {commands.map((command) => (
                <CommandItem
                  key={command.key}
                  value={command.title}
                  onSelect={() => {
                    if (!editor.isEditable) return;
                    command.run();
                    if (command.key !== "image" && command.key !== "link") onClose();
                  }}
                >
                  <command.icon className="size-4" />

                  <span>{command.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      )}
    </EditorFloatingMenu>
  );
}
