import type { TemplateBundle } from "./template-spec.schema";

import { isTemplateSlug } from "@/core/templates/template-slugs";
import { readRuntimeJson } from "@/core/utils/runtime-json";

export const TEMPLATE_BUNDLES_DIRECTORY = "features/templates/bundles";

export async function loadTemplateBundle(slug: string): Promise<TemplateBundle | null> {
  if (!isTemplateSlug(slug)) return null;
  return readRuntimeJson<TemplateBundle>(`${TEMPLATE_BUNDLES_DIRECTORY}/${slug}.json`);
}
