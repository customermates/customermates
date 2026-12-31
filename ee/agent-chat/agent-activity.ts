import { z } from "zod";
import { AgentActivityContextSchema, agentToolInputContext } from "./agent-activity-context";
import { SurfaceKeySchema, ViewKeySchema } from "@/core/data-view/data-view-identity.schema";
import { dataViewNavigationHref } from "@/core/data-view/data-view-links";
import { isJsonObject, jsonObjectOrEmpty } from "@/core/utils/json-object";

import { isApprovalFreeActionCall, readOnlyActionsForTool } from "./gated-tools";
import { recordToolRisk } from "./record-tool-risk";
import type { AgentToolIdentity } from "./tool-identity";
import type { AgentSurface } from "./agent-surface-policy";
import { internalToolIdentity, isInternalToolIdentity, WIKI_WEBSITE_IMPORT_TOOL_NAME } from "./tool-identity";

import { sanitizeAgentPlainText } from "./agent-output-safety";
import { isWikiProposalWrite } from "./agent-wiki-proposal-policy";
import { ANALYZE_RECORDS_TOOL_NAME, LOAD_TOOLSET_TOOL_NAME } from "./agent-toolset-routing";

const ViewMutationActionSchema = z.enum(["create", "update", "select", "delete", "reset"]);
const DataViewNavigationHrefSchema = z
  .string()
  .refine((value) => dataViewNavigationHref(value) !== null)
  .transform((value) => dataViewNavigationHref(value) as string);

export type AgentTranslator = (key: string, values?: Record<string, string | number>) => string;

export const AGENT_ACTIVITY_KINDS = [
  "workspace.read",
  "workspace.inspect",
  "profile.configure",
  "customFields.read",
  "views.read",
  "views.configure",
  "views.delete",
  "widgets.read",
  "widgets.create",
  "widgets.update",
  "widgets.delete",
  "widgets.configure",
  "docs.search",
  "docs.read",
  "web.search",
  "records.read",
  "records.analyze",
  "records.create",
  "records.update",
  "records.delete",
  "records.link",
  "proposals.create",
  "proposals.update",
  "proposals.delete",
  "messages.read",
  "messages.send",
  "messages.draft",
  "messages.discard",
  "messages.triage",
  "team.manage",
  "roles.manage",
  "webhooks.manage",
  "accounts.connect",
  "workspace.configure",
  "interface.inspect",
  "interface.navigate",
  "interface.tour",
  "interface.interact",
  "tools.load",
  "routines.read",
  "routines.create",
  "routines.update",
  "routines.delete",
  "routines.configure",
  "rules.create",
  "rules.manage",
  "support.escalate",
  "generic",
] as const;

export type AgentActivityKind = (typeof AGENT_ACTIVITY_KINDS)[number];

const PERMANENT_RECORDS_DELETE_COPY = "records.deletePermanent";
type AgentActivityCopyKind = AgentActivityKind | typeof PERMANENT_RECORDS_DELETE_COPY;

export const AGENT_ACTIVITY_COPY_KINDS: readonly AgentActivityCopyKind[] = [
  ...AGENT_ACTIVITY_KINDS,
  PERMANENT_RECORDS_DELETE_COPY,
];

export const AGENT_ACTIVITY_RESOURCES = ["widgets", "messages", "wiki"] as const;

export type AgentActivityResource = (typeof AGENT_ACTIVITY_RESOURCES)[number];
export type AgentActivityRisk = "read" | "write" | "sensitive";

const AGENT_CONSEQUENCE_ACTIONS = [
  "email.send",
  "chat.send",
  "draft.save",
  "draft.discard",
  "thread.update",
  "thread.move",
  "support.request",
  "team.invite",
  "team.update",
  "team.remove",
  "role.save",
  "role.delete",
  "webhook.create",
  "webhook.update",
  "webhook.delete",
  "webhook.resend",
  "webhook.inspect",
  "routine.pause",
  "routine.run",
  "routine.delete",
  "rule.create",
  "rule.update",
  "rule.enable",
  "rule.disable",
  "rule.delete",
  "calendarSubscription.revoke",
  "records.delete",
  "workspace.configure",
  "account.connect",
  "social.invite",
  "social.accept",
  "social.cancel",
  "social.publish",
  "social.repost",
  "social.comment",
  "salesList.save",
  "external.manage",
] as const;

export const AGENT_RULE_TRIGGER_KINDS = [
  "recordCreated",
  "recordUpdated",
  "fieldChanged",
  "dateReached",
  "messageReceived",
  "formSubmitted",
  "webhookReceived",
  "bookingChanged",
  "schedule",
] as const;
export const AGENT_RULE_EFFECT_KINDS = ["setField", "createRecord", "notify", "callWebhook"] as const;

export const AgentActivityRuleSchema = z
  .object({
    trigger: z.enum(AGENT_RULE_TRIGGER_KINDS).optional(),
    effects: z
      .array(
        z
          .object({
            kind: z.enum(AGENT_RULE_EFFECT_KINDS),
            title: z.string().max(200).transform(sanitizeAgentPlainText).optional(),
          })
          .strict(),
      )
      .max(4),
    live: z.boolean().optional(),
  })
  .strict();

export const AgentActivityConsequenceSchema = z
  .object({
    action: z.enum(AGENT_CONSEQUENCE_ACTIONS),
    target: z.string().max(240).transform(sanitizeAgentPlainText).optional(),
    subject: z.string().max(200).transform(sanitizeAgentPlainText).optional(),
    preview: z.string().max(240).transform(sanitizeAgentPlainText).optional(),
    count: z.number().int().min(0).max(100).optional(),
    state: z.string().max(80).transform(sanitizeAgentPlainText).optional(),
    cc: z.string().max(240).transform(sanitizeAgentPlainText).optional(),
    bcc: z.string().max(240).transform(sanitizeAgentPlainText).optional(),
    attachments: z.number().int().min(0).max(100).optional(),
    draftFiles: z.boolean().optional(),
    rule: AgentActivityRuleSchema.optional(),
  })
  .strict();

export type AgentActivityConsequence = z.infer<typeof AgentActivityConsequenceSchema>;

export const AgentActivityDescriptorSchema = z.preprocess(
  (value) => {
    if (!isJsonObject(value)) return value;
    return value.kind === "interface.configure" ? { ...value, kind: "interface.interact" } : value;
  },
  z
    .object({
      kind: z.enum(AGENT_ACTIVITY_KINDS),
      resource: z.enum(AGENT_ACTIVITY_RESOURCES).optional(),
      affectedResources: z.array(z.enum(AGENT_ACTIVITY_RESOURCES)).max(8),
      risk: z.enum(["read", "write", "sensitive"]),
      count: z.number().int().min(1).max(500).optional(),
      consequence: AgentActivityConsequenceSchema.optional(),
      permanent: z.literal(true).optional(),
      context: AgentActivityContextSchema.optional(),
      viewSurfaceKey: SurfaceKeySchema.optional(),
      viewAction: ViewMutationActionSchema.optional(),
      viewKey: ViewKeySchema.optional(),
      viewHref: DataViewNavigationHrefSchema.optional(),
      viewProposed: z.literal(true).optional(),
      viewProposal: z.record(z.string(), z.json()).optional(),
    })
    .refine((descriptor) => !descriptor.viewHref || descriptor.kind === "views.configure"),
);

export type AgentActivityDescriptor = z.infer<typeof AgentActivityDescriptorSchema>;

const TOOL_RESOURCE: Record<string, AgentActivityResource | undefined> = {
  manage_widgets: "widgets",
  get_messaging_threads: "messages",
  get_activities: "messages",
  get_calendars: "messages",
  send_chat_message: "messages",
  send_email: "messages",
  save_message_draft: "messages",
  discard_message_draft: "messages",
  update_messaging_thread: "messages",
  move_email_thread: "messages",
};

function descriptor(
  kind: AgentActivityKind,
  resource: AgentActivityResource | undefined,
  risk: AgentActivityRisk,
  affectedResources: AgentActivityResource[] = resource ? [resource] : [],
  consequence?: AgentActivityConsequence,
): AgentActivityDescriptor {
  return consequence
    ? { kind, resource, risk, affectedResources, consequence }
    : { kind, resource, risk, affectedResources };
}

function safeText(value: unknown, max: number) {
  if (typeof value !== "string") return undefined;
  const sanitized = sanitizeAgentPlainText(value).replace(/\s+/g, " ").trim();
  return sanitized ? sanitized.slice(0, max) : undefined;
}

function safeStringList(value: unknown, maxItems = 3) {
  if (!Array.isArray(value)) return undefined;
  const values = value
    .flatMap((item) => {
      if (typeof item === "string") return [item];
      const attendee = jsonObjectOrEmpty(item);
      const label = attendee.display_name ?? attendee.identifier;
      return typeof label === "string" ? [label] : [];
    })
    .map((item) => safeText(item, 100))
    .filter((item): item is string => Boolean(item))
    .slice(0, maxItems);
  return values.length ? values.join(", ").slice(0, 240) : undefined;
}

function boundedCount(value: unknown) {
  return Array.isArray(value) ? Math.min(value.length, 500) : undefined;
}

function cardCount(...values: unknown[]) {
  const lists = values.filter(Array.isArray);
  const total = lists.reduce((sum, list) => sum + list.length, 0);
  return lists.length ? Math.min(100, total) : undefined;
}

function cutText(value: unknown, max: number) {
  const text = safeText(value, max + 1);
  return text && text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function cutAddress(value: unknown, max = 100) {
  const address = safeText(value, 2_000);
  if (!address || address.length <= max) return address;
  const head = Math.floor(max / 3);
  return `${address.slice(0, head)}…${address.slice(head + 1 - max)}`;
}

function recipientList(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const addresses = value
    .map((item) => cutAddress(typeof item === "string" ? item : jsonObjectOrEmpty(item).identifier))
    .filter((item): item is string => Boolean(item));
  let shown = "";
  for (const [index, address] of addresses.entries()) {
    const remaining = addresses.length - index - 1;
    const next = shown ? `${shown}, ${address}` : address;
    const reserve = remaining > 0 ? ` +${remaining}`.length : 0;
    if (next.length + reserve > 240) return `${shown} +${remaining + 1}`.trim();
    shown = next;
  }
  return shown || undefined;
}

type AgentActivityRule = z.infer<typeof AgentActivityRuleSchema>;

function isRuleTrigger(value: unknown): value is (typeof AGENT_RULE_TRIGGER_KINDS)[number] {
  return typeof value === "string" && (AGENT_RULE_TRIGGER_KINDS as readonly string[]).includes(value);
}

function isRuleEffect(value: unknown): value is (typeof AGENT_RULE_EFFECT_KINDS)[number] {
  return typeof value === "string" && (AGENT_RULE_EFFECT_KINDS as readonly string[]).includes(value);
}

function ruleTitle(value: unknown) {
  return safeText(typeof value === "string" ? value.replace(/\s*:?\s*\{\{[^}]*\}\}/g, "") : value, 200);
}

function ruleActivity(details: Record<string, unknown>): AgentActivityRule {
  const trigger = jsonObjectOrEmpty(details.trigger).kind;
  const effects = Array.isArray(details.effects)
    ? details.effects.slice(0, 4).flatMap((entry) => {
        const effect = jsonObjectOrEmpty(entry);
        if (!isRuleEffect(effect.kind)) return [];
        const title =
          effect.kind === "createRecord"
            ? ruleTitle(jsonObjectOrEmpty(effect.title).text)
            : effect.kind === "notify"
              ? ruleTitle(effect.title)
              : undefined;
        return [{ kind: effect.kind, ...(title ? { title } : {}) }];
      })
    : [];
  return {
    ...(isRuleTrigger(trigger) ? { trigger } : {}),
    effects,
    ...(typeof details.enabled === "boolean" ? { live: details.enabled } : {}),
  };
}

function actionValue(input: Record<string, unknown>) {
  return typeof input.action === "string" ? input.action : undefined;
}

function isMultiplexedRead(toolName: string, details: Record<string, unknown>): boolean {
  const action = actionValue(details);
  return Boolean(action && readOnlyActionsForTool(internalToolIdentity(toolName))?.includes(action));
}

function multiplexedRisk(toolName: string, details: Record<string, unknown>): "write" | "sensitive" {
  return isApprovalFreeActionCall(internalToolIdentity(toolName), details) ? "write" : "sensitive";
}

export function describeAgentTool(
  identity: AgentToolIdentity,
  input: unknown,
  surface?: AgentSurface,
): AgentActivityDescriptor {
  const activity = describeAgentToolAction(identity, input, surface);
  const context = isInternalToolIdentity(identity) ? agentToolInputContext(identity.name, input) : undefined;
  return context ? { ...activity, context } : activity;
}

function describeAgentToolAction(
  identity: AgentToolIdentity,
  input: unknown,
  surface: AgentSurface | undefined,
): AgentActivityDescriptor {
  if (!isInternalToolIdentity(identity)) return descriptor("generic", undefined, "sensitive");

  const toolName = identity.name;
  const resource = TOOL_RESOURCE[toolName];
  const details = jsonObjectOrEmpty(input);
  const recordRisk = recordToolRisk(toolName, input);
  if (recordRisk) {
    if (toolName === "configure_record_model")
      return descriptor(recordRisk === "read" ? "customFields.read" : "workspace.configure", undefined, recordRisk);

    if (toolName === "manage_record_files") {
      const action = actionValue(details);
      if (recordRisk === "read") return descriptor("records.read", undefined, recordRisk);
      if (action === "attach" || action === "rename" || (action === "upload" && typeof details.recordId === "string"))
        return descriptor("records.update", undefined, recordRisk);
      return descriptor("generic", undefined, recordRisk);
    }

    if (toolName === "mutate_crm_record") {
      const mutation = jsonObjectOrEmpty(details.mutation);
      const action = actionValue(mutation);
      const kind =
        action === "create"
          ? "records.create"
          : action === "update" || action === "updateMany"
            ? "records.update"
            : action === "delete" || action === "deleteMany"
              ? "records.delete"
              : action === "link" || action === "unlink"
                ? "records.link"
                : "generic";
      if (kind !== "records.delete") return descriptor(kind, undefined, recordRisk);
      const count = action === "deleteMany" ? boundedCount(mutation.targets) : 1;
      return {
        ...descriptor(kind, undefined, recordRisk, [], {
          action: "records.delete",
          ...(count ? { count } : {}),
        }),
        ...(mutation.permanent === true ? { permanent: true as const } : {}),
      };
    }
    return descriptor(recordRisk === "read" ? "records.read" : "workspace.configure", undefined, recordRisk);
  }

  if (toolName === "list_ui_targets") return descriptor("interface.inspect", undefined, "read");
  if (toolName === LOAD_TOOLSET_TOOL_NAME) return descriptor("tools.load", undefined, "read");
  if (toolName === ANALYZE_RECORDS_TOOL_NAME) return descriptor("records.analyze", undefined, "read");
  if (toolName === "get_workspace_context") return descriptor("workspace.inspect", undefined, "read");
  if (toolName === "navigate" || toolName === "highlight_element")
    return descriptor("interface.navigate", undefined, "read");
  if (toolName === "start_tour") return descriptor("interface.tour", undefined, "read");
  if (toolName === "web_search") return descriptor("web.search", undefined, "read");
  if (toolName === WIKI_WEBSITE_IMPORT_TOOL_NAME) return descriptor("records.create", "wiki", "write");
  if (toolName === "manage_wiki_pages") {
    const action = actionValue(details);
    if (isMultiplexedRead(toolName, details)) return descriptor("records.read", "wiki", "read");
    if (isWikiProposalWrite(identity, details, surface)) {
      const count = action === "create" ? boundedCount(details.pages) : 1;
      const kind =
        action === "create" ? "proposals.create" : action === "update" ? "proposals.update" : "proposals.delete";
      return { ...descriptor(kind, "wiki", "write"), ...(count ? { count } : {}) };
    }
    if (action === "create") {
      const count = boundedCount(details.pages);
      return {
        ...descriptor("records.create", "wiki", "write"),
        ...(count ? { count } : {}),
      };
    }
    if (action === "update") return { ...descriptor("records.update", "wiki", "write"), count: 1 };
    if (action === "delete") {
      return {
        ...descriptor("records.delete", "wiki", "sensitive", ["wiki"], {
          action: "records.delete",
          count: 1,
        }),
        count: 1,
      };
    }
    return descriptor("workspace.configure", "wiki", multiplexedRisk(toolName, details));
  }
  if (toolName === "request_support") {
    return descriptor("support.escalate", undefined, "sensitive", [], {
      action: "support.request",
      subject: safeText(details.subject, 200),
      preview: safeText(details.body, 240),
    });
  }
  if (toolName === "manage_calendar" && actionValue(details) === "revoke") {
    return descriptor("generic", undefined, multiplexedRisk(toolName, details), [], {
      action: "calendarSubscription.revoke",
    });
  }
  if (toolName === "manage_record_detail_layout" || toolName === "manage_calendar") {
    const read = isMultiplexedRead(toolName, details);
    return descriptor(
      read ? "views.read" : "views.configure",
      undefined,
      read ? "read" : multiplexedRisk(toolName, details),
    );
  }
  if (toolName === "manage_data_views") {
    const surface = SurfaceKeySchema.safeParse(details.surfaceKey);
    const action = ViewMutationActionSchema.safeParse(details.action);
    const view = ViewKeySchema.safeParse(details.viewKey);
    const read = isMultiplexedRead(toolName, details);
    return {
      ...descriptor(
        read ? "views.read" : details.action === "delete" ? "views.delete" : "views.configure",
        undefined,
        read ? "read" : multiplexedRisk(toolName, details),
        [],
        details.action === "delete" ? { action: "records.delete", count: 1 } : undefined,
      ),
      ...(surface.success ? { viewSurfaceKey: surface.data } : {}),
      ...(action.success ? { viewAction: action.data } : {}),
      ...(view.success ? { viewKey: view.data } : {}),
    };
  }
  if (toolName === "manage_trash") {
    const action = actionValue(details);
    if (action === "delete_permanently" || action === "empty") {
      return {
        ...descriptor("generic", undefined, "sensitive", [], {
          action: "records.delete",
        }),
        permanent: true,
        ...(action === "delete_permanently" && boundedCount(details.itemIds)
          ? { count: boundedCount(details.itemIds) }
          : {}),
      };
    }
    return descriptor(
      "generic",
      undefined,
      action === "preview" ? "read" : action === "restore" ? "write" : "sensitive",
    );
  }
  if (toolName === "manage_widgets") {
    const action = actionValue(details);
    const kind: AgentActivityKind =
      action === "list" || action === "get"
        ? "widgets.read"
        : action === "create"
          ? "widgets.create"
          : action === "update"
            ? "widgets.update"
            : action === "delete"
              ? "widgets.delete"
              : "widgets.configure";
    return descriptor(
      kind,
      "widgets",
      isMultiplexedRead(toolName, details) ? "read" : multiplexedRisk(toolName, details),
      ["widgets"],
      action === "delete" ? { action: "records.delete", count: 1 } : undefined,
    );
  }
  if (toolName === "manage_routines") {
    const action = actionValue(details);
    const kind: AgentActivityKind =
      action === "list" || action === "runs"
        ? "routines.read"
        : action === "create"
          ? "routines.create"
          : action === "update"
            ? "routines.update"
            : action === "delete"
              ? "routines.delete"
              : "routines.configure";
    const consequenceAction =
      action === "pause"
        ? "routine.pause"
        : action === "run_now"
          ? "routine.run"
          : action === "delete"
            ? "routine.delete"
            : undefined;
    const risk = isMultiplexedRead(toolName, details) ? "read" : multiplexedRisk(toolName, details);
    return consequenceAction
      ? descriptor(kind, undefined, risk, [], { action: consequenceAction })
      : descriptor(kind, undefined, risk);
  }
  if (toolName === "manage_rules" && !isMultiplexedRead(toolName, details)) {
    const action = actionValue(details);
    const rule = ruleActivity(details);
    const consequenceAction =
      action === "create"
        ? "rule.create"
        : action === "enable"
          ? "rule.enable"
          : action === "disable"
            ? "rule.disable"
            : action === "delete"
              ? "rule.delete"
              : "rule.update";
    return descriptor(
      action === "create" ? "rules.create" : "rules.manage",
      undefined,
      multiplexedRisk(toolName, details),
      [],
      {
        action: consequenceAction,
        rule: { ...rule, ...(action === "create" ? { live: details.enabled !== false } : {}) },
      },
    );
  }
  if (isMultiplexedRead(toolName, details)) return descriptor("workspace.read", undefined, "read");
  if (toolName === "update_my_profile") return descriptor("profile.configure", undefined, "write");

  if (toolName === "manage_roles") {
    const action = actionValue(details);
    return descriptor("roles.manage", undefined, multiplexedRisk(toolName, details), [], {
      action: action === "save" ? "role.save" : "role.delete",
      target: safeText(jsonObjectOrEmpty(details.role).name, 240),
    });
  }
  if (toolName === "manage_team") {
    const action = actionValue(details);
    if (action === "invite_link") return descriptor("team.manage", undefined, multiplexedRisk(toolName, details));
    return descriptor("team.manage", undefined, multiplexedRisk(toolName, details), [], {
      action: action === "invite" ? "team.invite" : action === "remove_member" ? "team.remove" : "team.update",
      target: action === "invite" ? safeStringList(details.emails) : "the selected team member",
      count: action === "invite" ? boundedCount(details.emails) : undefined,
      state: safeText(details.status, 80),
    });
  }
  if (toolName === "manage_webhooks") {
    const action = actionValue(details);
    const consequenceAction =
      action === "create"
        ? "webhook.create"
        : action === "update"
          ? "webhook.update"
          : action === "delete"
            ? "webhook.delete"
            : action === "resend_delivery"
              ? "webhook.resend"
              : "webhook.inspect";
    return descriptor("webhooks.manage", undefined, multiplexedRisk(toolName, details), [], {
      action: consequenceAction,
      target: safeText(details.url, 240),
      preview: safeText(details.description, 240),
      count: boundedCount(details.events),
      state: typeof details.enabled === "boolean" ? (details.enabled ? "enabled" : "disabled") : undefined,
    });
  }
  if (toolName === "export_crm_records") return descriptor("records.read", undefined, "read");
  if (toolName === "import_crm_records") return descriptor("generic", undefined, "sensitive");
  if (toolName === "manage_connected_accounts") {
    const action = actionValue(details);
    return descriptor("generic", undefined, multiplexedRisk(toolName, details), [], {
      action: "external.manage",
      state: safeText(action, 80),
    });
  }
  if (toolName === "connect_messaging_account") {
    return descriptor("accounts.connect", undefined, "write", [], {
      action: "account.connect",
      target: safeText(details.channel, 80),
    });
  }
  if (toolName === "manage_social_relations") {
    const action = actionValue(details);
    const consequenceAction =
      action === "invite"
        ? "social.invite"
        : action === "accept"
          ? "social.accept"
          : action === "cancel"
            ? "social.cancel"
            : "external.manage";
    return descriptor("generic", undefined, multiplexedRisk(toolName, details), [], {
      action: consequenceAction,
      target: safeText(details.targetLabel, 120),
      preview: action === "invite" ? cutText(details.message, 240) : undefined,
    });
  }
  if (toolName === "publish_social_post") {
    return descriptor("generic", undefined, "sensitive", [], {
      action: details.quotedPostId ? "social.repost" : "social.publish",
      preview: safeText(details.text, 240),
    });
  }
  if (toolName === "comment_on_social_post") {
    return descriptor("generic", undefined, "sensitive", [], {
      action: "social.comment",
      preview: safeText(details.text, 240),
    });
  }
  if (toolName === "linkedin_manage_sales_lists") {
    return descriptor("generic", undefined, multiplexedRisk(toolName, details), [], {
      action: actionValue(details) === "save" ? "salesList.save" : "external.manage",
      target: safeText(details.targetLabel, 120),
      state: safeText(details.listLabel, 80),
    });
  }
  if (toolName === "search_docs") return descriptor("docs.search", undefined, "read");
  if (toolName === "get_docs_page") return descriptor("docs.read", undefined, "read");
  if (toolName === "get_messaging_threads" || toolName === "get_activities" || toolName === "get_calendars")
    return descriptor("messages.read", "messages", "read");
  if (toolName === "send_email") {
    return descriptor("messages.send", "messages", "write", ["messages"], {
      action: "email.send",
      target: recipientList(details.to),
      cc: recipientList(details.cc),
      bcc: recipientList(details.bcc),
      subject: cutText(details.subject, 200),
      preview: cutText(details.body, 240),
      count: cardCount(details.to),
      attachments: cardCount(details.fileIds, details.attachments) || undefined,
      draftFiles: (typeof details.draftMessageId === "string" && !Array.isArray(details.fileIds)) || undefined,
    });
  }
  if (toolName === "send_chat_message") {
    const reply = typeof details.threadId === "string";
    const text = [details.text, details.inmailSignature].filter((part) => typeof part === "string").join("\n");
    return descriptor("messages.send", "messages", "write", ["messages"], {
      action: "chat.send",
      target: reply ? undefined : recipientList(details.attendeeIdentifiers),
      subject: cutText(details.inmailSubject, 200),
      preview: cutText(text, 240),
      count: reply ? undefined : cardCount(details.attendeeIdentifiers),
    });
  }
  if (toolName === "save_message_draft") {
    return descriptor("messages.draft", "messages", "write", ["messages"], {
      action: "draft.save",
      subject: safeText(details.subject, 200),
      preview: safeText(details.body, 240),
    });
  }
  if (toolName === "discard_message_draft") {
    return descriptor("messages.discard", "messages", "write", ["messages"], {
      action: "draft.discard",
    });
  }
  if (toolName === "update_messaging_thread") {
    return descriptor("messages.triage", "messages", "write", ["messages"], {
      action: "thread.update",
      state: safeText(details.state, 80),
    });
  }
  if (toolName === "move_email_thread") {
    return descriptor("messages.triage", "messages", "write", ["messages"], {
      action: "thread.move",
    });
  }

  return descriptor("generic", resource, "read");
}

type ActivityCopy = {
  running: string;
  approval: string;
  done: string;
  error: string;
  cancelled: string;
  detail?: string;
};

export const AGENT_APPROVAL_COPY_KINDS: readonly AgentActivityCopyKind[] = [
  "generic",
  "records.delete",
  PERMANENT_RECORDS_DELETE_COPY,
  "widgets.configure",
  "widgets.delete",
  "support.escalate",
  "messages.discard",
  "messages.draft",
  "messages.send",
  "messages.triage",
  "team.manage",
  "roles.manage",
  "webhooks.manage",
  "workspace.configure",
  "routines.configure",
  "routines.delete",
  "rules.create",
  "rules.manage",
  "views.configure",
  "views.delete",
  "workspace.configure",
];

function countedResourceCopy(
  count: number | undefined,
  resourceKey: AgentActivityResource | undefined,
  t: AgentTranslator,
  resource: string | undefined,
) {
  if (count === undefined) return resource ?? t("AgentChat.activity.defaultRecords");
  const key = resourceKey ?? "records";

  return t(`AgentChat.activity.counted.${key}`, { count });
}

function ruleTriggerText(kind: (typeof AGENT_RULE_TRIGGER_KINDS)[number], t: AgentTranslator) {
  switch (kind) {
    case "recordCreated":
      return t("AgentChat.activity.rule.trigger.recordCreated");
    case "recordUpdated":
      return t("AgentChat.activity.rule.trigger.recordUpdated");
    case "fieldChanged":
      return t("AgentChat.activity.rule.trigger.fieldChanged");
    case "dateReached":
      return t("AgentChat.activity.rule.trigger.dateReached");
    case "messageReceived":
      return t("AgentChat.activity.rule.trigger.messageReceived");
    case "formSubmitted":
      return t("AgentChat.activity.rule.trigger.formSubmitted");
    case "webhookReceived":
      return t("AgentChat.activity.rule.trigger.webhookReceived");
    case "bookingChanged":
      return t("AgentChat.activity.rule.trigger.bookingChanged");
    case "schedule":
      return t("AgentChat.activity.rule.trigger.schedule");
  }
}

function ruleEffectText(effect: AgentActivityRule["effects"][number], t: AgentTranslator) {
  switch (effect.kind) {
    case "setField":
      return t("AgentChat.activity.rule.effect.setField");
    case "callWebhook":
      return t("AgentChat.activity.rule.effect.callWebhook");
    case "createRecord":
      return effect.title ? t("AgentChat.activity.rule.effect.createRecord", { title: effect.title }) : undefined;
    case "notify":
      return effect.title ? t("AgentChat.activity.rule.effect.notify", { title: effect.title }) : undefined;
  }
}

function ruleSummary(rule: AgentActivityRule | undefined, t: AgentTranslator) {
  if (!rule?.trigger) return undefined;
  const effects = rule.effects.map((effect) => ruleEffectText(effect, t)).filter((text) => text !== undefined);
  if (effects.length === 0) return undefined;
  return t("AgentChat.activity.consequence.ruleSummary", {
    when: ruleTriggerText(rule.trigger, t),
    then: effects.join(", "),
  });
}

function agentConsequenceDetail(activity: AgentActivityDescriptor, t: AgentTranslator) {
  const consequence = activity.consequence;
  if (!consequence) return undefined;

  const compact = (values: Array<string | undefined>) =>
    values.filter((value): value is string => Boolean(value)).join(" · ");
  const count = consequence.count;
  const labelled = (name: string, value: string | undefined) =>
    value ? `${t(`AgentChat.activity.label.${name}`)}: ${value}` : undefined;
  const preview = labelled("preview", consequence.preview);
  const subject = labelled("subject", consequence.subject);
  const recipient = labelled("to", consequence.target);

  switch (consequence.action) {
    case "email.send":
      return compact([
        recipient ?? (consequence.cc || consequence.bcc ? undefined : t("AgentChat.activity.consequence.emailSend")),
        labelled("cc", consequence.cc),
        labelled("bcc", consequence.bcc),
        subject,
        consequence.attachments
          ? t("AgentChat.activity.label.attachments", { count: consequence.attachments })
          : undefined,
        consequence.draftFiles ? t("AgentChat.activity.label.draftFiles") : undefined,
        preview,
      ]);
    case "chat.send":
      return compact([recipient ?? t("AgentChat.activity.consequence.chatSend"), subject, preview]);
    case "draft.save":
      return compact([t("AgentChat.activity.consequence.draftSave"), subject, preview]);
    case "draft.discard":
      return t("AgentChat.activity.consequence.draftDiscard");
    case "thread.move":
      return t("AgentChat.activity.consequence.threadMove");
    case "routine.pause":
      return t("AgentChat.activity.consequence.routinePause");
    case "routine.run":
      return t("AgentChat.activity.consequence.routineRun");
    case "routine.delete":
      return t("AgentChat.activity.consequence.routineDelete");
    case "rule.create":
    case "rule.update":
      return compact([
        consequence.action === "rule.update" ? t("AgentChat.activity.consequence.ruleUpdate") : undefined,
        ruleSummary(consequence.rule, t),
        consequence.rule?.live === undefined
          ? undefined
          : consequence.rule.live
            ? t("AgentChat.activity.consequence.ruleLive")
            : t("AgentChat.activity.consequence.ruleDraft"),
      ]);
    case "rule.enable":
      return t("AgentChat.activity.consequence.ruleEnable");
    case "rule.disable":
      return t("AgentChat.activity.consequence.ruleDisable");
    case "rule.delete":
      return t("AgentChat.activity.consequence.ruleDelete");
    case "calendarSubscription.revoke":
      return t("AgentChat.activity.consequence.calendarSubscriptionRevoke");
    case "thread.update":
      return consequence.state
        ? t("AgentChat.activity.consequence.threadUpdateState", {
            state: consequence.state,
          })
        : t("AgentChat.activity.consequence.threadUpdate");
    case "support.request":
      return compact([subject, preview]);
    case "team.invite":
      return consequence.target
        ? t("AgentChat.activity.consequence.teamInviteTarget", {
            count: count ?? 1,
            target: consequence.target,
          })
        : t("AgentChat.activity.consequence.teamInvite");
    case "role.save":
      return compact([t("AgentChat.activity.consequence.roleSave"), consequence.target]);
    case "role.delete":
      return t("AgentChat.activity.consequence.roleDelete");
    case "team.update":
      return compact([t("AgentChat.activity.consequence.teamUpdate"), consequence.state]);
    case "team.remove":
      return t("AgentChat.activity.consequence.teamRemove");
    case "webhook.create":
      return compact([
        t("AgentChat.activity.consequence.webhookCreate"),
        consequence.target,
        count === undefined ? undefined : t("AgentChat.activity.consequence.webhookEvents", { count }),
      ]);
    case "webhook.update":
      return compact([t("AgentChat.activity.consequence.webhookUpdate"), consequence.target, consequence.state]);
    case "webhook.delete":
      return t("AgentChat.activity.consequence.webhookDelete");
    case "webhook.resend":
      return t("AgentChat.activity.consequence.webhookResend");
    case "webhook.inspect":
      return t("AgentChat.activity.consequence.webhookInspect");
    case "records.delete":
      return activity.permanent
        ? t("AgentChat.activity.consequence.recordsDeletePermanent")
        : t("AgentChat.activity.consequence.recordsDelete", {
            count: count ?? 1,
          });
    case "workspace.configure":
      return consequence.state;
    case "account.connect":
      return consequence.target
        ? t("AgentChat.activity.consequence.accountConnectTarget", {
            target: consequence.target,
          })
        : t("AgentChat.activity.consequence.accountConnect");
    case "social.invite":
      return compact([
        consequence.target
          ? t("AgentChat.activity.consequence.socialInviteTarget", {
              target: consequence.target,
            })
          : t("AgentChat.activity.consequence.socialInvite"),
        preview,
      ]);
    case "social.accept":
      return consequence.target
        ? t("AgentChat.activity.consequence.socialAcceptTarget", {
            target: consequence.target,
          })
        : t("AgentChat.activity.consequence.socialAccept");
    case "social.cancel":
      return consequence.target
        ? t("AgentChat.activity.consequence.socialCancelTarget", {
            target: consequence.target,
          })
        : t("AgentChat.activity.consequence.socialCancel");
    case "social.publish":
      return compact([t("AgentChat.activity.consequence.socialPublish"), preview]);
    case "social.repost":
      return compact([t("AgentChat.activity.consequence.socialRepost"), preview]);
    case "social.comment":
      return compact([t("AgentChat.activity.consequence.socialComment"), preview]);
    case "salesList.save":
      return consequence.target && consequence.state
        ? t("AgentChat.activity.consequence.salesListSaveTarget", {
            target: consequence.target,
            list: consequence.state,
          })
        : t("AgentChat.activity.consequence.salesListSave");
    case "external.manage":
      return t("AgentChat.activity.consequence.externalManage");
  }
}

export function agentActivityCopy(activity: AgentActivityDescriptor, t: AgentTranslator): ActivityCopy {
  const resource = activity.resource ? t(`AgentChat.activity.resource.${activity.resource}`) : undefined;
  const mutationTarget = countedResourceCopy(activity.count, activity.resource, t, resource);
  const detail =
    agentConsequenceDetail(activity, t) ??
    (resource ? resource.charAt(0).toUpperCase() + resource.slice(1) : undefined);
  const context = activity.context
    ? activity.context.additionalCount
      ? t("AgentChat.activity.contextMore", {
          labels: activity.context.labels.join(", "),
          count: activity.context.additionalCount,
        })
      : activity.context.labels.join(", ")
    : undefined;
  const contextual = (action: string) => (context ? t("AgentChat.activity.contextual", { action, context }) : action);
  const copyKind: AgentActivityCopyKind =
    activity.permanent && activity.kind === "records.delete" ? PERMANENT_RECORDS_DELETE_COPY : activity.kind;
  const state = (name: "running" | "done" | "error") =>
    t(`AgentChat.activity.state.${copyKind}.${name}`, {
      count: activity.count ?? 0,
      resource: resource ?? t("AgentChat.activity.yourRecords"),
      target: mutationTarget,
    });

  const approval =
    activity.permanent && activity.kind === "generic"
      ? t("AgentChat.activity.approval.genericPermanent", {
          target: context ?? mutationTarget,
        })
      : AGENT_APPROVAL_COPY_KINDS.includes(copyKind)
        ? t(`AgentChat.activity.approval.${copyKind}`, {
            count: activity.count ?? 0,
            resource: resource ?? t("AgentChat.activity.yourRecords"),
            target: mutationTarget,
          })
        : state("running");

  return {
    running: contextual(state("running")),
    approval: activity.permanent && activity.kind === "generic" ? approval : contextual(approval),
    done: contextual(state("done")),
    error: contextual(state("error")),
    cancelled: contextual(t("AgentChat.activity.cancelled")),
    ...(detail ? { detail } : {}),
  };
}

export function agentActivityGroupSummary(
  statuses: readonly ("running" | "done" | "error" | "cancelled")[],
  t: AgentTranslator,
) {
  if (statuses.includes("running")) return t("AgentChat.ui.thinking");

  const counts = statuses.reduce(
    (result, status) => {
      result[status] += 1;
      return result;
    },
    { done: 0, error: 0, cancelled: 0, running: 0 },
  );
  return [
    counts.done ? t("AgentChat.ui.activityComplete", { count: counts.done }) : undefined,
    counts.error ? t("AgentChat.ui.activityError", { count: counts.error }) : undefined,
    counts.cancelled ? t("AgentChat.ui.activityCancelled", { count: counts.cancelled }) : undefined,
  ]
    .filter((segment): segment is string => Boolean(segment))
    .join(" · ");
}
