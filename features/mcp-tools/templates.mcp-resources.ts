import type { McpTool } from "./mcp-tool";

import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { z } from "zod";

import { getGetSubscriptionInteractor, getUserService } from "@/core/di";
import { resolveActiveTenantUser } from "@/core/decorators/resolve-tenant-user";
import { compileTemplate } from "@/features/templates/compile-template";
import { compileTemplateAutomation } from "@/features/templates/compile-template-automation";
import { templateDeployment } from "@/features/templates/template-deployment";
import { renderTemplatePrompt } from "@/features/templates/template-prompt";
import { listOfferedTemplates, loadTemplate } from "@/features/templates/template-registry";
import { type TemplateSlug, isTemplateSlug } from "@/core/templates/template-slugs";
import { routineAllowanceOf } from "@/ee/subscription/entitlements";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locale-registry";
import { MCP_ENDPOINT_PATH } from "@/features/auth/mcp-resource";
import { env } from "@/env";

import { registerMcpPrompt, registerMcpResource, type AnyMcpServer } from "./mcp-server";
import { MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO, MCP_TEMPLATE_RESOURCE_INFO } from "./server-metadata";

const TEMPLATE_UNAVAILABLE = "This template is not available in this workspace.";

async function workspaceLocale(): Promise<string> {
  try {
    const user = await resolveActiveTenantUser(() => getUserService().getActiveTenantUserOrThrow());
    return isAppLocale(user.displayLanguage) ? user.displayLanguage : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

async function workspaceRoutineAllowance(): Promise<number | "unlimited" | null> {
  try {
    const subscription = await getGetSubscriptionInteractor().invoke();
    return subscription.ok ? routineAllowanceOf(subscription.data) : null;
  } catch {
    return null;
  }
}

function offeredTemplateSlugs(): TemplateSlug[] {
  return listOfferedTemplates({ locale: DEFAULT_LOCALE, deployment: templateDeployment() }).map(
    (listing) => listing.slug,
  );
}

function offeredSlug(value: unknown): TemplateSlug | null {
  return isTemplateSlug(value) && offeredTemplateSlugs().includes(value) ? value : null;
}

async function templateResourceContents(slug: TemplateSlug, locale: string) {
  const { spec, text } = await loadTemplate(slug, locale);
  const { plan, extras } = compileTemplate(spec, text);
  const automationRules = compileTemplateAutomation(spec, extras.rules);
  return {
    slug,
    locale: text.locale,
    name: text.name,
    summary: text.summary,
    spec,
    text,
    plan,
    extras,
    automationRules,
  };
}

export async function templatePromptText(slug: TemplateSlug, locale: string, workspace?: string): Promise<string> {
  const { spec, text } = await loadTemplate(slug, locale);
  return renderTemplatePrompt(spec, text, {
    connected: true,
    ...(workspace ? { mcpUrl: `${env.BASE_URL}${MCP_ENDPOINT_PATH}`, workspace } : {}),
    routineAllowance: await workspaceRoutineAllowance(),
  });
}

function slugCompletions(value: string): string[] {
  const prefix = value.trim().toLowerCase();
  return offeredTemplateSlugs().filter((slug) => slug.startsWith(prefix));
}

function registerTemplatePrompt(server: AnyMcpServer) {
  registerMcpPrompt(server, {
    ...MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO,
    argsSchema: {
      template: completable(
        z.string().min(1).max(60).describe(MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO.arguments[0].description),
        slugCompletions,
      ),
      workspace: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(MCP_SETUP_FROM_TEMPLATE_PROMPT_INFO.arguments[1].description),
    },
    notFoundMessage: TEMPLATE_UNAVAILABLE,
    read: async ({ template, workspace }) => {
      const slug = offeredSlug(template?.trim().toLowerCase());
      return slug && templatePromptText(slug, await workspaceLocale(), workspace?.trim() || undefined);
    },
  });
}

function registerTemplateResources(server: AnyMcpServer, signedIn: boolean) {
  registerMcpResource(server, {
    ...MCP_TEMPLATE_RESOURCE_INFO,
    list: async () => {
      const locale = signedIn ? await workspaceLocale() : DEFAULT_LOCALE;
      return {
        resources: listOfferedTemplates({ locale, deployment: templateDeployment() }).map((listing) => ({
          uri: `templates://${listing.slug}`,
          name: listing.slug,
          title: listing.name,
          description: listing.summary,
          mimeType: MCP_TEMPLATE_RESOURCE_INFO.mimeType,
        })),
      };
    },
    complete: { slug: slugCompletions },
    notFoundMessage: TEMPLATE_UNAVAILABLE,
    read: async (variables) => {
      const slug = offeredSlug(String(variables.slug ?? "").toLowerCase());
      return slug && JSON.stringify(await templateResourceContents(slug, await workspaceLocale()));
    },
  });
}

export function registerTemplateMcpFeatures(server: AnyMcpServer, tools: readonly McpTool[], signedIn: boolean) {
  const names = new Set(tools.map((tool) => tool.name));
  if (!names.has("get_workspace_context") || !names.has("discover_record_types")) return;
  registerTemplatePrompt(server);
  registerTemplateResources(server, signedIn);
}
