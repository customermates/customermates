import type { ReactNode } from "react";
import type { ActivityEntryDto } from "@/ee/messaging/activities/activities.schema";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { DomainEvent } from "@/features/event/domain-events";

const { passthrough } = vi.hoisted(() => ({
  passthrough: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock("mobx-react-lite", () => ({ observer: <T>(component: T) => component }));
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => Object.assign((key: string) => key, { has: () => false }),
}));
vi.mock("@/core/stores/root-store.provider", () => ({ useRootStore: () => ({ userModalStore: {} }) }));
vi.mock("@/core/stores/use-hydrated-intl-store", () => ({
  useHydratedIntlStore: () => ({ formatNumericalShortDateTime: () => "date" }),
}));
vi.mock("@/components/records/use-record-href", () => ({
  usePresetRecordHref: () => () => undefined,
  useOpenPresetRecord: () => vi.fn(),
}));
vi.mock("@/components/data-view/use-column-label", () => ({
  useCanonicalColumnLabel: () => (field: string) => field,
}));
vi.mock("../activities-row", () => ({
  useActorViaLabel: () => (actor: { via?: { name: string } }) => (actor.via ? `via ${actor.via.name}` : undefined),
  useSystemActorLabel: () => () => "System",
  auditCategory: () => ({ icon: () => null, tone: "neutral" }),
  DetailHeader: () => null,
  IdentityAvatar: () => null,
  TypeBadge: () => null,
}));
vi.mock("@/components/records/record-value", () => ({
  RecordValue: ({ result }: { result: { state: string; value?: { text?: string; value?: unknown } } }) =>
    result.state === "value" ? String(result.value?.text ?? result.value?.value ?? "rich") : result.state,
}));
vi.mock("@/components/shared/avatar-stack", () => ({
  AvatarStack: ({ items }: { items: Array<{ firstName: string }> }) => items.map((item) => item.firstName).join(","),
}));
vi.mock("@/components/chip/app-chip-stack", () => ({
  AppChipStack: ({ items, variant }: { items: Array<{ label: string }>; variant?: string }) =>
    `${variant ?? "default"}:${items.map((item) => item.label).join(",")}`,
}));
vi.mock("@/components/card/app-card", () => ({ AppCard: passthrough }));
vi.mock("@/components/card/app-card-body", () => ({ AppCardBody: passthrough }));

const { AuditDetail } = await import("../audit-detail");
const { RecordAuditDetail } = await import("../record-audit-detail");

const EMPTY = '<span data-empty-value=""></span>';
const ARROW = "lucide-arrow-right";
const BASE = {
  id: "entry-1",
  at: new Date("2026-10-06T10:00:00Z"),
  actor: { firstName: "Max", lastName: "Example", avatarUrl: null, email: "max@example.test" },
  records: { primary: null, related: [], relatedOverflow: 0 },
};

function text(fieldId: string, value: string) {
  return {
    fieldId,
    label: "Name",
    valueType: "text",
    format: null,
    options: [],
    value: { state: "value", value: { kind: "text", text: value } },
  };
}

function richText(fieldId: string, text: string | null) {
  const value =
    text === null
      ? { state: "restricted" }
      : {
          state: "value",
          value: {
            kind: "richText",
            documentJson: JSON.stringify({
              type: "doc",
              content: [{ type: "paragraph", content: [{ type: "text", text }] }],
            }),
          },
        };
  return { fieldId, label: "Notes", valueType: "richText", format: null, options: [], value };
}

function renderRecord(fields: unknown[]) {
  const entry = {
    ...BASE,
    kind: "record",
    event: "record.updated",
    changes: {
      ref: { typeId: "type-1", recordId: "record-1" },
      fields,
      assignments: null,
      identities: null,
      links: [],
      related: [],
    },
    members: [],
    lists: {},
  } as unknown as Extract<ActivityEntryDto, { kind: "record" }>;
  return renderToStaticMarkup(createElement(RecordAuditDetail, { entry }));
}

describe("change detail", () => {
  it("shows a record field change as previous → current on one line, without value cards", () => {
    const entry = {
      ...BASE,
      kind: "record",
      event: "record.updated",
      changes: {
        ref: { typeId: "type-1", recordId: "record-1" },
        fields: [{ fieldId: "field-1", before: text("field-1", "Old name"), after: text("field-1", "New name") }],
        assignments: { before: [], after: ["user-1"] },
        identities: null,
        links: [],
        related: [
          {
            label: "Deals",
            before: [],
            after: [{ ref: { typeId: "type-deals", recordId: "deal-1" }, title: "Renewal" }],
          },
        ],
      },
      members: [{ id: "user-1", firstName: "Ada", lastName: "Lovelace", avatarUrl: null }],
      lists: { "type-deals": { icon: "handshake", color: "info" } },
    } as unknown as Extract<ActivityEntryDto, { kind: "record" }>;
    const markup = renderToStaticMarkup(createElement(RecordAuditDetail, { entry }));

    expect(markup).toMatch(new RegExp(`Name.*Old name.*${ARROW}.*New name`));
    expect(markup).toMatch(new RegExp(`RecordModel.assignedTo.*${EMPTY}.*${ARROW}.*default:Ada Lovelace`));
    expect(markup).toMatch(new RegExp(`Deals.*${EMPTY}.*${ARROW}.*info:Renewal`));
    expect(markup).not.toContain("RecordModel.previousValue");
    expect(markup).not.toContain("rounded-md border p-3");
  });

  it("lists the values of a created record without arrows, members by name and formatted text once", () => {
    const entry = {
      ...BASE,
      kind: "record",
      event: "record.created",
      changes: {
        ref: { typeId: "type-1", recordId: "record-1" },
        fields: [
          { fieldId: "field-1", before: null, after: text("field-1", "Nova") },
          { fieldId: "field-2", before: null, after: richText("field-2", "Pilot approved") },
        ],
        assignments: { before: [], after: ["user-1"] },
        identities: null,
        links: [],
        related: [],
      },
      members: [{ id: "user-1", firstName: "Ada", lastName: "Lovelace", avatarUrl: null }],
      lists: {},
    } as unknown as Extract<ActivityEntryDto, { kind: "record" }>;
    const markup = renderToStaticMarkup(createElement(RecordAuditDetail, { entry }));

    expect(markup).toMatch(/Name.*Nova/);
    expect(markup).toMatch(/RecordModel.assignedTo.*default:Ada Lovelace/);
    expect(markup.split("Pilot approved")).toHaveLength(2);
    expect(markup).not.toContain(ARROW);
    expect(markup).not.toContain(EMPTY);
  });

  it("shows the values of an admin creation and of a deletion as a plain list without arrows", () => {
    const render = (event: DomainEvent) =>
      renderToStaticMarkup(
        createElement(AuditDetail, {
          entry: {
            ...BASE,
            kind: "audit",
            event,
            changes: [{ field: "url", snapshot: true, previous: undefined, current: "https://receiver.example" }],
            subject: null,
          },
        }),
      );

    for (const event of [DomainEvent.WEBHOOK_CREATED, DomainEvent.WEBHOOK_DELETED]) {
      const markup = render(event);
      expect(markup).toContain("https://receiver.example");
      expect(markup).not.toContain(ARROW);
      expect(markup).not.toContain(EMPTY);
    }
  });

  it("shows a record access change per type and role as previous → current", () => {
    const markup = renderToStaticMarkup(
      createElement(AuditDetail, {
        entry: {
          ...BASE,
          kind: "configuration",
          event: "record_grants.updated",
          changes: [{ field: "grants", label: "Contacts · Auditors", previous: ["readAll"], current: ["update"] }],
        },
      }),
    );

    expect(markup).toMatch(
      new RegExp(`Contacts · Auditors.*RoleModal.readAccess: RoleModal.readAll.*${ARROW}.*RoleModal.edit`),
    );
  });

  it("keeps a snapshot of an event that is neither a creation nor a deletion as a plain value", () => {
    const markup = renderToStaticMarkup(
      createElement(AuditDetail, {
        entry: {
          ...BASE,
          kind: "audit",
          event: DomainEvent.RECORDS_EXPORTED,
          changes: [{ field: "count", snapshot: true, previous: undefined, current: 42 }],
          subject: null,
        },
      }),
    );

    expect(markup).toContain("42");
    expect(markup).not.toContain(ARROW);
    expect(markup).not.toContain("data-empty-value");
  });

  it("diffs rich text by line, skips a change without a visible difference and falls back for restricted values", () => {
    const diff = renderRecord([
      { fieldId: "notes-1", before: richText("notes-1", "Old notes"), after: richText("notes-1", "New notes") },
    ]);
    expect(diff).toContain("Old notes");
    expect(diff).toContain("New notes");
    expect(diff).toContain("bg-success/10");

    const unchanged = renderRecord([
      { fieldId: "notes-1", before: richText("notes-1", "Same"), after: richText("notes-1", "Same") },
    ]);
    expect(unchanged).not.toContain("Notes");

    const restricted = renderRecord([
      { fieldId: "notes-1", before: richText("notes-1", null), after: richText("notes-1", "Visible") },
    ]);
    expect(restricted).toMatch(new RegExp(`restricted.*${ARROW}.*Visible`));
    expect(restricted).not.toContain("bg-success/10");
  });

  it("renders an image from an outside host in formatted text as a load button, never with its address as source", () => {
    const remote = "https://tracker.example.net/pixel.png";
    const uploaded = "/api/v1/files/file-1/content";
    const withImages = (fieldId: string, text: string) => ({
      ...richText(fieldId, text),
      value: {
        state: "value",
        value: {
          kind: "richText",
          documentJson: JSON.stringify({
            type: "doc",
            content: [
              { type: "paragraph", content: [{ type: "text", text }] },
              { type: "paragraph", content: [{ type: "image", attrs: { src: remote, alt: "Logo" } }] },
              { type: "paragraph", content: [{ type: "image", attrs: { src: uploaded, alt: "Upload" } }] },
            ],
          }),
        },
      },
    });

    const created = renderToStaticMarkup(
      createElement(RecordAuditDetail, {
        entry: {
          ...BASE,
          kind: "record",
          event: "record.created",
          changes: {
            ref: { typeId: "type-1", recordId: "record-1" },
            fields: [{ fieldId: "notes-1", before: null, after: withImages("notes-1", "Pilot") }],
            assignments: null,
            identities: null,
            links: [],
            related: [],
          },
          members: [],
          lists: {},
        } as unknown as Extract<ActivityEntryDto, { kind: "record" }>,
      }),
    );
    const diff = renderRecord([
      { fieldId: "notes-1", before: richText("notes-1", "Pilot"), after: withImages("notes-1", "Pilot") },
    ]);

    for (const markup of [created, diff]) {
      expect(markup).not.toContain(remote);
      expect(markup).toMatch(/<button[^>]*data-remote-image[^>]*>Editor\.loadRemoteImage<\/button>/);
      expect(markup).toContain(`src="${uploaded}"`);
    }
  });
});
