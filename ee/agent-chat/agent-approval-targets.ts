import {
  getGetMessagingThreadInteractor,
  getGetRecordInteractor,
  getGetRecordModelInteractor,
  getManageDataViewsInteractor,
  getQueryTrashInteractor,
} from "@/core/di";
import type { MessagingThread } from "@/ee/messaging/messaging.schema";

import { jsonObjectOrEmpty } from "@/core/utils/json-object";
import { identifierLabel } from "@/ee/messaging/thread-display";
import { AgentActivityContextSchema, agentActivityContextLabel } from "./agent-activity-context";
import { cutAddress, describeAgentTool, type AgentActivityDescriptor } from "./agent-activity";
import { internalToolIdentity } from "./tool-identity";

export type ResolvedAgentApprovalTarget = {
  activity: AgentActivityDescriptor;
  names: string[];
};

function context(labels: string[], total: number) {
  const limited = labels.filter(Boolean).slice(0, 3);
  if (!limited.length) return undefined;
  return AgentActivityContextSchema.parse({
    labels: limited.map((label) => label.slice(0, 80)),
    ...(total > limited.length ? { additionalCount: Math.min(500, total - limited.length) } : {}),
  });
}

const LABEL_MAX = 80;
const HANDLE_MAX = 48;

function fitted(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function participantLabel(thread: MessagingThread, participant: MessagingThread["participants"][number]) {
  const handle = cutAddress(identifierLabel(thread.provider, participant.identifier), HANDLE_MAX);
  const name = agentActivityContextLabel(participant.displayName);
  if (!handle) return name;
  if (!name || name === handle) return handle;
  return `${fitted(name, LABEL_MAX - handle.length - 3)} (${handle})`;
}

function conversationLabels(thread: MessagingThread, email: boolean): string[] {
  const subject = agentActivityContextLabel(thread.subject);
  if (email && subject) return [subject];
  const others = thread.participants.filter((participant) => !participant.isSelf);
  const people = (others.length ? others : thread.participants)
    .map((participant) => participantLabel(thread, participant))
    .filter((label): label is string => Boolean(label));
  if (thread.type === "single") return people;
  const name = agentActivityContextLabel(thread.name);
  return name ? [`“${fitted(name, LABEL_MAX - 2)}”`, ...people] : people;
}

export async function resolvedAgentApprovalActivity(
  toolName: string,
  input: unknown,
): Promise<ResolvedAgentApprovalTarget> {
  const activity = describeAgentTool(internalToolIdentity(toolName), input);
  const data = jsonObjectOrEmpty(input);
  if ((toolName === "send_chat_message" || toolName === "send_email") && typeof data.threadId === "string") {
    const read = await getGetMessagingThreadInteractor().invoke({ threadId: data.threadId, pageSize: 1 });
    if (!read.ok) return { activity, names: [] };
    const labels = conversationLabels(read.data.thread, toolName === "send_email");
    const target = context(labels, labels.length);
    return { activity: target ? { ...activity, context: target } : activity, names: [] };
  }
  if (toolName === "manage_data_views" && data.action === "delete") {
    if (typeof data.name !== "string" || typeof data.viewKey !== "string" || typeof data.surfaceKey !== "string")
      return { activity: { ...activity, context: undefined }, names: [] };
    const read = await getManageDataViewsInteractor().invoke({
      action: "read",
      surfaceKey: data.surfaceKey as never,
      viewKey: data.viewKey,
    });
    const actual = read.ok ? read.data.items?.[0]?.name : null;
    return actual === data.name
      ? { activity, names: [actual] }
      : { activity: { ...activity, context: undefined }, names: [] };
  }
  if (toolName === "manage_trash" && (data.action === "delete_permanently" || data.action === "empty")) {
    const itemIds = Array.isArray(data.itemIds)
      ? data.itemIds.filter((id): id is string => typeof id === "string")
      : [];
    const labels: string[] = [];
    const names: string[] = [];
    const foundIds: string[] = [];
    let total = 0;
    for (let page = 1; page <= (data.action === "empty" ? 1 : 5); page += 1) {
      const result = await getQueryTrashInteractor().invoke({
        ...(data.action === "delete_permanently" ? { itemIds } : {}),
        page,
        pageSize: data.action === "empty" ? 3 : 100,
      });
      if (!result.ok) return { activity: { ...activity, context: undefined }, names: [] };
      total = result.data.total;
      labels.push(...result.data.items.map((item) => `${item.kind}: ${item.label}`));
      names.push(...result.data.items.map((item) => item.label));
      foundIds.push(...result.data.items.map((item) => item.id));
      if (labels.length >= Math.min(total, itemIds.length) || data.action === "empty") break;
    }
    if (
      total === 0 ||
      (data.action === "delete_permanently" &&
        (total !== new Set(itemIds).size || itemIds.some((id) => !foundIds.includes(id))))
    )
      return { activity: { ...activity, context: undefined }, names: [] };
    const target =
      data.action === "empty"
        ? context([`all ${total} items in Trash`, ...labels], 1)
        : context(labels, itemIds.length);
    return target
      ? { activity: { ...activity, context: target }, names }
      : { activity: { ...activity, context: undefined }, names: [] };
  }
  if (toolName === "mutate_crm_record") {
    const mutation = jsonObjectOrEmpty(data.mutation);
    if (mutation.action !== "delete" && mutation.action !== "deleteMany") return { activity, names: [] };
    const targets = mutation.action === "deleteMany" ? mutation.targets : [{ ref: mutation.ref }];
    if (!Array.isArray(targets)) return { activity: { ...activity, context: undefined }, names: [] };
    const refs = targets.map((target) => jsonObjectOrEmpty(jsonObjectOrEmpty(target).ref));
    const typeIds = [...new Set(refs.map((ref) => ref.typeId).filter((id): id is string => typeof id === "string"))];
    const model = await getGetRecordModelInteractor().invoke({ typeIds });
    if (!model.ok) return { activity: { ...activity, context: undefined }, names: [] };
    const labels: string[] = [];
    const names: string[] = [];
    for (const ref of refs.slice(0, 3)) {
      if (typeof ref.typeId !== "string" || typeof ref.recordId !== "string") continue;
      const type = model.data.types.find((candidate) => candidate.id === ref.typeId);
      const record = await getGetRecordInteractor().invoke({
        typeId: ref.typeId,
        recordId: ref.recordId,
      });
      if (!record.ok || !type) return { activity: { ...activity, context: undefined }, names: [] };
      const value = record.data.fields.find((field) => field.fieldId === type.primaryFieldId)?.result;
      if (value?.state !== "value" || value.value.kind !== "text")
        return { activity: { ...activity, context: undefined }, names: [] };
      labels.push(`${type.label}: ${value.value.value}`);
      names.push(value.value.value);
    }
    const target = context(labels, refs.length);
    return target
      ? { activity: { ...activity, context: target }, names }
      : { activity: { ...activity, context: undefined }, names: [] };
  }
  return { activity, names: [] };
}
