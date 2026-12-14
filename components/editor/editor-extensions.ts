import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { TableKit } from "@tiptap/extension-table";

import { ImageWithLinkFallback } from "./image-extension";

export function editorExtensions(loadRemoteImageLabel?: (host: string) => string) {
  return [
    StarterKit.configure({
      heading: {
        levels: [1, 2, 3],
      },
    }),
    TaskList,
    TaskItem,
    ImageWithLinkFallback.configure({ inline: true, ...(loadRemoteImageLabel ? { loadRemoteImageLabel } : {}) }),
    TableKit,
  ];
}

export const baseExtensions = editorExtensions();

export const editorSchema = getSchema(baseExtensions);
