export type ApiReferencePage = { data: { _openapi?: unknown } };

export function apiReferenceField(page: ApiReferencePage, field: "route" | "tag"): string {
  const openApi = page.data._openapi;
  const value = openApi && typeof openApi === "object" ? Reflect.get(openApi, field) : undefined;
  if (typeof value === "string") return value;
  throw new Error(`A page of the API reference has no ${field} of the API description`);
}

export function apiGroupTitle(tag: string): string {
  return `${tag[0].toUpperCase()}${tag.slice(1)}`.replaceAll("-", " ");
}
