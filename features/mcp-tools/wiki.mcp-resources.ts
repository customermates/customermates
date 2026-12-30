import * as ErrorReporter from "@/core/observability/server";
import { z } from "zod";

import { getGetWikiCatalogInteractor, getGetWikiPageInteractor } from "@/core/di";
import { env } from "@/env";
import { appErrorDetailsInCauseChain } from "@/core/errors/app-errors";
import { redactUnexpectedError } from "@/core/errors/redact-unexpected-error";
import { externalizeWikiPageLinks } from "@/features/wiki/wiki-markdown-links";
import { registerMcpResource, type AnyMcpServer } from "./mcp-server";
import { mcpWorkspaceSlug } from "./mcp-workspace-slug";
import { withoutForgedMarkers } from "@/core/validation/untrusted-markers";
import {
  UNTRUSTED_RECORD_TEXT_HANDLING,
  containsUntrustedText,
  untrustedWikiText,
  withUntrustedWikiCatalogText,
} from "./untrusted-record-content";

const RESOURCE_UNAVAILABLE = "Knowledge Base resource is unavailable.";

async function wikiResourceBoundary(read: () => Promise<string | null>): Promise<string | null> {
  try {
    return withoutForgedMarkers(await read());
  } catch (error) {
    if (!appErrorDetailsInCauseChain(error)) {
      ErrorReporter.captureException(
        redactUnexpectedError(error, "The Knowledge Base MCP resource could not be read."),
      );
    }
    throw new Error(RESOURCE_UNAVAILABLE);
  }
}

async function wikiCatalogText(page: number | null) {
  if (page === null) return null;
  const result = await getGetWikiCatalogInteractor().invoke({ page });
  if (!result.ok) return null;
  const catalog = withUntrustedWikiCatalogText(result.data);
  const marked = containsUntrustedText(JSON.stringify(catalog));
  return JSON.stringify(marked ? { ...catalog, untrustedTextHandling: UNTRUSTED_RECORD_TEXT_HANDLING } : catalog);
}

async function wikiPageText(id: string | null) {
  if (id === null) return null;
  const result = await getGetWikiPageInteractor().invoke({ id });
  if (!result.ok) return null;
  return untrustedWikiText(
    externalizeWikiPageLinks(result.data.markdown, env.BASE_URL, await mcpWorkspaceSlug()),
    result.data,
  );
}

function catalogPage(value: unknown): number | null {
  const parsed = z.coerce
    .number()
    .int()
    .min(1)
    .safeParse(value ?? 1);
  if (!parsed.success) return null;
  return parsed.data;
}

function wikiPageId(value: unknown): string | null {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) return null;
  return parsed.data;
}

export function registerWikiMcpResources(server: AnyMcpServer) {
  registerMcpResource(server, {
    name: "workspace-wiki-catalog",
    uri: "customermates://wiki/catalog?page=1",
    title: "Knowledge Base catalog",
    description:
      "Permission-checked entry point: the Operating Guide, the procedure index with when-to-use triggers, and the first knowledge catalog page",
    mimeType: "application/json",
    notFoundMessage: RESOURCE_UNAVAILABLE,
    read: () => wikiResourceBoundary(() => wikiCatalogText(1)),
  });

  registerMcpResource(server, {
    name: "workspace-wiki-catalog-page",
    uriTemplate: "customermates://wiki/catalog{?page}",
    title: "Knowledge Base catalog page",
    description: "A paginated Knowledge Base catalog page",
    mimeType: "application/json",
    notFoundMessage: RESOURCE_UNAVAILABLE,
    read: (variables) => wikiResourceBoundary(() => wikiCatalogText(catalogPage(variables.page))),
  });

  registerMcpResource(server, {
    name: "workspace-wiki-page",
    uriTemplate: "customermates://wiki/page/{id}",
    title: "Knowledge Base page",
    description:
      "A permission-checked Knowledge Base page addressed by its stable UUID; an unverified page's text arrives between untrusted-content markers",
    mimeType: "text/markdown",
    notFoundMessage: RESOURCE_UNAVAILABLE,
    read: (variables) => wikiResourceBoundary(() => wikiPageText(wikiPageId(variables.id))),
  });
}
