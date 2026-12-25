"use client";

import type { Editor as TiptapEditor } from "@tiptap/core";
import type { EditorView } from "@tiptap/pm/view";
import type { ResolvedPos } from "@tiptap/pm/model";

import { Slice } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import { useEditor, EditorContent } from "@tiptap/react";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "tiptap-markdown";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { editorExtensions } from "@/core/rich-text/document-schema";
import { findPastedImageUrl } from "@/core/rich-text/image-extension";
import { hasMarkdownBlockStructure, parseMarkdownToJSON } from "@/core/rich-text/markdown";

import { headingAnchors } from "./heading-anchor-extension";
import { opensSlashMenuAt } from "./slash-trigger";

import { BubbleMenu } from "./bubble-menu";
import { FormattingToolbar } from "./formatting-toolbar";
import { type EditorAnchorRect } from "./use-editor-anchor";
import { SlashMenu } from "./slash-menu";
import { TabKey } from "./tab-key-extension";
import { TableMenu } from "./table-menu";

import { cn } from "@/core/utils/cn";

import "./editor.scss";

type Props = {
  data?: object;
  onChange?: (data: object) => void;
  readOnly?: boolean;
  label?: string;
  invalid?: boolean;
  describedBy?: string;
  inline?: boolean;
  autoFocus?: boolean;
  toolbar?: boolean;
  toolbarClassName?: string;
  contentClassName?: string;
  onToolbarActivate?: () => void;
  headingIdPrefix?: string;
};

function findEnclosingTableStart($pos: ResolvedPos): number | null {
  for (let depth = $pos.depth; depth > 0; depth--)
    if ($pos.node(depth).type.name === "table") return $pos.before(depth);

  return null;
}

function replaceContent(editor: TiptapEditor, content: object) {
  const { from } = editor.state.selection;
  const isWriting = editor.isFocused;

  editor
    .chain()
    .setContent(content)
    .command(({ tr }) => {
      if (isWriting) tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))));
      return true;
    })
    .run();
}

export function Editor({
  data,
  onChange,
  readOnly = false,
  label,
  invalid = false,
  describedBy,
  inline = false,
  autoFocus = false,
  toolbar = false,
  toolbarClassName,
  contentClassName,
  onToolbarActivate,
  headingIdPrefix,
}: Props) {
  const t = useTranslations();
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [slashAnchorRect, setSlashAnchorRect] = useState<EditorAnchorRect | null>(null);
  const [slashTrigger, setSlashTrigger] = useState<number | null>(null);
  const [showBubbleMenu, setShowBubbleMenu] = useState(false);
  const [bubbleAnchorRect, setBubbleAnchorRect] = useState<EditorAnchorRect | null>(null);
  const [showTableMenu, setShowTableMenu] = useState(false);
  const [tableAnchorRect, setTableAnchorRect] = useState<EditorAnchorRect | null>(null);
  const [tableAnchorPos, setTableAnchorPos] = useState<number | null>(null);
  const isSettingContentRef = useRef(false);
  const toolbarKeyRef = useRef(false);

  const showBubbleMenuForSelection = useCallback(
    (view: EditorView) => {
      if (readOnly) return;
      const { from, to } = view.state.selection;
      const hasSelection = from !== to;

      if (hasSelection && !view.state.selection.empty) setShowBubbleMenu(true);
    },
    [readOnly],
  );

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      ...editorExtensions((host) => t("Editor.loadRemoteImage", { host })),
      ...(headingIdPrefix ? [headingAnchors(headingIdPrefix)] : []),
      TabKey,
      Placeholder.configure({
        placeholder: t("Editor.placeholder"),
      }),
      Markdown.configure({
        html: false,
      }),
    ],
    content: data,
    onUpdate: ({ editor }) => {
      if (!isSettingContentRef.current) onChange?.(editor.getJSON());
    },
    onSelectionUpdate: ({ editor }) => {
      const { from, to } = editor.state.selection;
      const hasSelection = from !== to;

      if (!hasSelection || editor.state.selection.empty) setShowBubbleMenu(false);

      const showsTableMenu = editor.isActive("table") && !hasSelection;
      setShowTableMenu(showsTableMenu);
      setTableAnchorPos(showsTableMenu ? findEnclosingTableStart(editor.state.selection.$from) : null);
    },
    editorProps: {
      attributes: {
        ...(label
          ? { role: "textbox", "aria-label": label, "aria-multiline": "true", "aria-readonly": String(readOnly) }
          : {}),
        ...(invalid ? { "aria-invalid": "true" } : {}),
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        class:
          "tiptap prose prose-base md:prose-sm max-w-none outline-none prose-headings:text-foreground prose-p:text-foreground prose-li:text-foreground prose-strong:text-foreground prose-em:text-foreground prose-code:text-foreground prose-code:bg-muted prose-code:px-1 prose-code:rounded prose-code:before:content-none prose-code:after:content-none prose-blockquote:text-foreground prose-blockquote:border-border prose-ul:text-foreground prose-ol:text-foreground",
      },
      handlePaste: (view, event) => {
        const pastedImageUrl = findPastedImageUrl(event.clipboardData);
        if (pastedImageUrl) {
          const image = view.state.schema.nodes.image.create({ src: pastedImageUrl });
          view.dispatch(view.state.tr.replaceSelectionWith(image));
          return true;
        }

        const text = event.clipboardData?.getData("text/plain");
        if (!text) return false;

        try {
          const json = parseMarkdownToJSON(text);
          const hasHtmlFlavour = event.clipboardData?.types.includes("text/html") ?? false;
          if (hasHtmlFlavour && !hasMarkdownBlockStructure(json)) return false;

          const doc = view.state.schema.nodeFromJSON(json);
          const slice = new Slice(doc.content, 0, 0);
          view.dispatch(view.state.tr.replaceSelection(slice));
          return true;
        } catch {
          return false;
        }
      },
      handleDOMEvents: {
        mouseup: (view) => {
          showBubbleMenuForSelection(view);
          return false;
        },
        keyup: (view, event) => {
          if (event.key !== "Escape") showBubbleMenuForSelection(view);
          return false;
        },
      },
      handleKeyDown: (view, event) => {
        if (event.key === "/" && !showSlashMenu && !event.isComposing && opensSlashMenuAt(view.state)) {
          const { selection } = view.state;
          const coords = view.coordsAtPos(selection.from);
          const position = selection.from;
          setSlashTrigger(position);
          setSlashAnchorRect({
            top: coords.top,
            left: coords.left,
            height: coords.bottom - coords.top,
            resolve: () => {
              const current = view.coordsAtPos(Math.min(position, view.state.doc.content.size));
              return new DOMRect(current.left, current.top, 0, current.bottom - current.top);
            },
          });
          setShowSlashMenu(true);
          return false;
        }

        if (showSlashMenu && event.key === "Escape") {
          event.preventDefault();
          setShowSlashMenu(false);
          return true;
        }

        if (showBubbleMenu && event.key === "Escape") {
          event.preventDefault();
          setShowBubbleMenu(false);
          return true;
        }

        if (showTableMenu && event.key === "Escape") {
          event.preventDefault();
          setShowTableMenu(false);
          return true;
        }

        return false;
      },
    },
  });

  useEffect(() => {
    if (!editor) return;

    const content = data ?? { type: "doc", content: [{ type: "paragraph" }] };
    const currentContent = editor.getJSON();
    if (JSON.stringify(currentContent) !== JSON.stringify(content)) {
      isSettingContentRef.current = true;
      replaceContent(editor, content);
      isSettingContentRef.current = false;
    }
  }, [editor, data]);

  useEffect(() => {
    if (!editor) return;
    if (editor.isEditable !== !readOnly) editor.setEditable(!readOnly, false);
    if (readOnly) {
      setShowBubbleMenu(false);
      setShowSlashMenu(false);
      setShowTableMenu(false);
    } else if (autoFocus) {
      if (toolbarKeyRef.current) editor.commands.setTextSelection(editor.state.doc.content.size);
      else editor.commands.focus("end");
    }
    toolbarKeyRef.current = false;
  }, [autoFocus, editor, readOnly]);

  useEffect(() => {
    function handleGlobalMouseUp() {
      if (editor?.view) {
        setTimeout(() => {
          showBubbleMenuForSelection(editor.view);
        }, 0);
      }
    }

    document.addEventListener("mouseup", handleGlobalMouseUp);
    return () => document.removeEventListener("mouseup", handleGlobalMouseUp);
  }, [editor, showBubbleMenuForSelection]);

  useEffect(() => {
    if (showBubbleMenu && editor) {
      const { from, to } = editor.state.selection;
      const { view } = editor;
      const start = view.coordsAtPos(from);
      const end = view.coordsAtPos(to);

      setBubbleAnchorRect({
        top: start.top,
        left: Math.min(start.left, end.left),
        width: Math.abs(end.left - start.left),
        height: end.bottom - start.top,
        resolve: () => {
          const currentSelection = view.state.selection;
          const currentStart = view.coordsAtPos(currentSelection.from);
          const currentEnd = view.coordsAtPos(currentSelection.to);
          const left = Math.min(currentStart.left, currentEnd.left);
          return new DOMRect(
            left,
            currentStart.top,
            Math.abs(currentEnd.left - currentStart.left),
            currentEnd.bottom - currentStart.top,
          );
        },
      });
    }
  }, [showBubbleMenu, editor]);

  useEffect(() => {
    if (showTableMenu && editor) {
      const resolve = () => {
        const position = Math.min(tableAnchorPos ?? editor.state.selection.from, editor.state.doc.content.size);
        const domNode = editor.view.nodeDOM(position);
        const tableElement =
          domNode instanceof HTMLTableElement
            ? domNode
            : domNode instanceof Element
              ? (domNode.querySelector("table") ?? domNode.closest("table"))
              : null;
        const anchor = tableElement ? tableElement.getBoundingClientRect() : editor.view.coordsAtPos(position);

        return new DOMRect(anchor.left, anchor.top, "width" in anchor ? anchor.width : 0, anchor.bottom - anchor.top);
      };
      const anchor = resolve();

      setTableAnchorRect({
        top: anchor.top,
        left: anchor.left,
        width: anchor.width,
        height: anchor.bottom - anchor.top,
        resolve,
      });
    }
  }, [showTableMenu, tableAnchorPos, editor]);

  if (!editor) return null;

  return (
    <div className={cn("relative", !inline && "min-h-52")}>
      {showBubbleMenu && !showTableMenu && !readOnly && (
        <BubbleMenu anchorRect={bubbleAnchorRect} editor={editor} onClose={() => setShowBubbleMenu(false)} />
      )}

      {showTableMenu && !readOnly && (
        <TableMenu anchorRect={tableAnchorRect} editor={editor} onClose={() => setShowTableMenu(false)} />
      )}

      {showSlashMenu && !readOnly && (
        <SlashMenu
          anchorRect={slashAnchorRect}
          editor={editor}
          triggerPosition={slashTrigger}
          onClose={() => setShowSlashMenu(false)}
        />
      )}

      {toolbar && (!readOnly || onToolbarActivate) && (
        <div
          role="presentation"
          onKeyDownCapture={(event) => {
            if (!readOnly || !onToolbarActivate || (event.key !== "Enter" && event.key !== " ")) return;
            toolbarKeyRef.current = true;
            onToolbarActivate();
          }}
          onPointerDownCapture={() => {
            if (readOnly) onToolbarActivate?.();
          }}
        >
          <FormattingToolbar className={toolbarClassName} editor={editor} />
        </div>
      )}

      <div className={contentClassName} data-editor-content="">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
