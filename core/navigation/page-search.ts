export type PageSearchParams = Record<string, string | string[] | undefined>;

export function pageSearch(params: PageSearchParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) search.append(key, entry);

  const serialized = search.toString();
  return serialized ? `?${serialized}` : "";
}
