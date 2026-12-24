import { BRAND_NAME, TITLE_SUFFIX } from "@/core/config/brand";

export const SEARCH_TITLE_LIMIT = 60;

export function brandedTitle(title: string): string {
  if (title.includes(BRAND_NAME)) return title;

  const branded = `${title}${TITLE_SUFFIX}`;

  return branded.length <= SEARCH_TITLE_LIMIT ? branded : title;
}
