import type { ApiReferencePage } from "@/features/docs/api-reference";

import { apiGroupTitle, apiReferenceField } from "@/features/docs/api-reference";

export function getDocMethod(doc: ApiReferencePage): string | undefined {
  const openApi = doc.data._openapi;
  if (!openApi || typeof openApi !== "object") return undefined;
  if ("webhook" in openApi && openApi.webhook === true) return "WEBHOOK";
  return "method" in openApi && typeof openApi.method === "string" ? openApi.method.toUpperCase() : undefined;
}

export type DocGroup<Doc> = { docs: Doc[]; id: string; title: string };

export function groupDocsByTag<Doc extends ApiReferencePage & { data: { title: string } }>(
  docs: readonly Doc[],
  compare: (a: string, b: string) => number,
): DocGroup<Doc>[] {
  const byTag = new Map<string, Doc[]>();
  for (const doc of docs) {
    const tag = apiReferenceField(doc, "tag");
    byTag.set(tag, [...(byTag.get(tag) ?? []), doc]);
  }

  return [...byTag]
    .map(([id, entries]) => ({
      docs: entries.sort((a, b) => compare(a.data.title, b.data.title)),
      id,
      title: apiGroupTitle(id),
    }))
    .sort((a, b) => compare(a.title, b.title));
}

export function getDocMethodColor(method: string | undefined) {
  switch (method?.toUpperCase()) {
    case "GET":
      return "success";
    case "POST":
      return "secondary";
    case "PUT":
    case "PATCH":
      return "warning";
    case "DELETE":
      return "destructive";
    default:
      return "secondary";
  }
}
