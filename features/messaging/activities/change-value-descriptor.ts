import type { ChipColor } from "@/constants/chip-colors";
import type { ActivityMemberDto, ActivitySubjectDto } from "@/features/activities/activities.schema";
import type { z } from "zod";
import type { RecordHistoryDisplayValueSchema } from "@/features/records/record-event.schema";
import type {
  CalculatedValue,
  RecordField,
  RecordScalar,
  RecordValueType,
} from "@/features/records/record-model.schema";
import type { RecordIdentityProvider } from "@/generated/prisma";

import { isEmpty } from "@/features/event/audit-changes";
import { USER_STATUS_COLORS_MAP } from "@/constants/user-statuses";
import { serializeJSONToMarkdown } from "@/components/editor/editor.utils";
import { memberName } from "@/core/utils/member-name";

type RecordHistoryDisplayValue = z.infer<typeof RecordHistoryDisplayValueSchema>;

type ChangeChoice = { id: string; label: string; color?: ChipColor; provider?: RecordIdentityProvider };

type ChangeLinkedRecord = { id: string; label: string; icon: string; color: ChipColor | null };

export type ChangeValueDescriptor =
  | { kind: "empty" }
  | { kind: "field"; field: RecordField; result: CalculatedValue }
  | { kind: "choices"; choices: ChangeChoice[] }
  | { kind: "members"; members: ActivityMemberDto[] }
  | { kind: "records"; records: ChangeLinkedRecord[] }
  | { kind: "richText"; markdown: string }
  | { kind: "image"; url: string; label: string }
  | { kind: "structured"; value: unknown };

export type ChangeValueLabels = {
  userStatus: (code: string) => string;
  provider: (code: string) => string;
  removalReason: (code: string) => string;
  legalDocument: (code: string) => string;
  wikiKind: (code: string) => string;
  event: (code: string) => string;
  country: (code: string) => string;
  currency: (code: string) => string;
  date: (value: string) => string;
  grant: (action: string) => string;
  resource: (code: string) => string;
  formerMember: string;
};

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const EMPTY: ChangeValueDescriptor = { kind: "empty" };

function scalarField(id: string, label: string, valueType: RecordValueType): RecordField {
  return {
    id,
    typeId: id,
    label,
    valueType,
    behavior: { kind: "input" },
    required: false,
    archived: false,
    publishedSummary: false,
    position: 0,
    format: null,
    options: [],
  } as unknown as RecordField;
}

function scalar(key: string, valueType: RecordValueType, value: RecordScalar): ChangeValueDescriptor {
  return { kind: "field", field: scalarField(key, key, valueType), result: { state: "value", value } };
}

function choices(values: unknown[], label: (value: string) => string, color?: (value: string) => ChipColor) {
  return {
    kind: "choices" as const,
    choices: values.map((value) => ({
      id: String(value),
      label: label(String(value)),
      ...(color ? { color: color(String(value)) } : {}),
    })),
  };
}

function markdownOf(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return serializeJSONToMarkdown(value as object);
  } catch {
    return "";
  }
}

export function auditValueDescriptor(
  key: string,
  value: unknown,
  labels: ChangeValueLabels,
  options: { isWikiEvent?: boolean } = {},
): ChangeValueDescriptor {
  if (isEmpty(value)) return EMPTY;
  if (options.isWikiEvent && key === "kind") return choices([value], labels.wikiKind);
  switch (key) {
    case "markdown":
      return { kind: "richText", markdown: markdownOf(value) };
    case "status":
      return choices(
        [value],
        labels.userStatus,
        (status) => USER_STATUS_COLORS_MAP[status as keyof typeof USER_STATUS_COLORS_MAP] ?? "secondary",
      );
    case "country":
      return choices([value], labels.country);
    case "currency":
      return choices([value], labels.currency);
    case "role":
      return choices([value], (role) => role);
    case "provider":
      return choices([value], labels.provider);
    case "removalReason":
      return choices([value], labels.removalReason);
    case "owner":
      if (typeof value === "object" && value !== null && "firstName" in value) {
        const owner = value as Partial<ActivityMemberDto> & { firstName: string };
        return {
          kind: "members",
          members: [
            {
              id: owner.id ?? owner.firstName,
              firstName: owner.firstName,
              lastName: owner.lastName ?? "",
              avatarUrl: owner.avatarUrl ?? null,
            },
          ],
        };
      }
      break;
    case "permissions":
      if (
        Array.isArray(value) &&
        value.every((item) => typeof item === "object" && item !== null && "resource" in item)
      ) {
        return {
          kind: "choices",
          choices: (value as Array<{ resource: string; action: string }>).map((permission) => ({
            id: `${permission.resource}:${permission.action}`,
            label: `${labels.resource(permission.resource)} · ${labels.grant(permission.action)}`,
          })),
        };
      }
      break;
    case "events":
    case "triggerEvents":
      return choices(Array.isArray(value) ? value : [value], labels.event);
    case "grants":
      return choices(Array.isArray(value) ? value : [value], labels.grant);
    case "changedDocuments":
      return choices(Array.isArray(value) ? value : [value], labels.legalDocument);
    case "versions":
      return {
        kind: "choices",
        choices: Object.entries(value as Record<string, unknown>).map(([document, version]) => ({
          id: document,
          label: `${labels.legalDocument(document)} · ${labels.date(String(version))}`,
        })),
      };
  }
  if (typeof value === "boolean") return scalar(key, "boolean", { kind: "boolean", value });
  if (typeof value === "number")
    return scalar(key, "number", { kind: "decimal", value: String(value), currency: null });
  if (typeof value === "string" && DATE_ONLY.test(value)) return scalar(key, "date", { kind: "date", value });
  if (typeof value === "string" && ISO_DATE_TIME.test(value))
    return scalar(key, "dateTime", { kind: "dateTime", value });
  if (typeof value === "string") return scalar(key, "text", { kind: "text", value });
  if (Array.isArray(value) && value.every((item) => typeof item === "string" || typeof item === "number"))
    return choices(value, (item) => item);
  return { kind: "structured", value };
}

function memberOrFormer(id: string, members: readonly ActivityMemberDto[], formerMember: string): ActivityMemberDto {
  return members.find((member) => member.id === id) ?? { id, firstName: formerMember, lastName: "", avatarUrl: null };
}

export function recordValueDescriptor(
  side: RecordHistoryDisplayValue | null,
  typeId: string,
  members: readonly ActivityMemberDto[],
  formerMember: string,
  image = false,
): ChangeValueDescriptor {
  if (!side || side.value.state === "missing") return EMPTY;
  if (image && side.value.state === "value" && side.value.value.kind === "text")
    return { kind: "image", url: side.value.value.value, label: side.label };
  if (side.value.state === "value" && side.value.value.kind === "member")
    return { kind: "members", members: [memberOrFormer(side.value.value.value, members, formerMember)] };
  if (side.value.state === "value" && side.value.value.kind === "file") {
    const files = side.files ?? [];
    return choices(side.value.value.value, (id) => files.find((file) => file.id === id)?.name ?? id);
  }
  if (side.value.state === "value" && side.value.value.kind === "richText") {
    let markdown = "";
    try {
      markdown = serializeJSONToMarkdown(JSON.parse(side.value.value.documentJson) as object);
    } catch {
      markdown = "";
    }
    return markdown ? { kind: "richText", markdown } : EMPTY;
  }
  const field = {
    ...scalarField(
      side.fieldId,
      side.label,
      side.valueType === "phone" || side.valueType === "email" ? "text" : side.valueType,
    ),
    typeId,
    format: side.format,
    options: side.options,
  } as RecordField;
  return { kind: "field", field, result: side.value };
}

function namedMember(member: ActivityMemberDto, formerMember: string): ActivityMemberDto {
  return `${member.firstName}${member.lastName}`.trim() ? member : { ...member, firstName: formerMember, lastName: "" };
}

export function subjectDescriptor(subject: ActivitySubjectDto, formerMember: string): ChangeValueDescriptor {
  return subject.kind === "user"
    ? { kind: "members", members: [namedMember(subject.member, formerMember)] }
    : { kind: "choices", choices: [{ id: subject.id, label: subject.label }] };
}

export function subjectLabel(subject: ActivitySubjectDto, formerMember: string): string {
  if (subject.kind !== "user") return subject.label;
  const member = namedMember(subject.member, formerMember);
  return memberName(member);
}

export function membersDescriptor(
  ids: readonly string[],
  members: readonly ActivityMemberDto[],
  formerMember: string,
): ChangeValueDescriptor {
  return ids.length ? { kind: "members", members: ids.map((id) => memberOrFormer(id, members, formerMember)) } : EMPTY;
}

export function recordsDescriptor(
  records: ReadonlyArray<{ ref: { typeId: string; recordId: string }; title: string }>,
  lists: Readonly<Record<string, { icon: string; color: ChipColor | null }>>,
): ChangeValueDescriptor {
  if (!records.length) return EMPTY;
  return {
    kind: "records",
    records: records.map((record) => ({
      id: `${record.ref.typeId}:${record.ref.recordId}`,
      label: record.title,
      icon: lists[record.ref.typeId]?.icon ?? "list",
      color: lists[record.ref.typeId]?.color ?? null,
    })),
  };
}
