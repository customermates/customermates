import { z } from "zod";

import {
  CalculatedValueSchema,
  RecordFieldSchema,
  RecordRefSchema,
  RecordValueTypeSchema,
} from "./record-model.schema";
import { RecordIdentitySchema } from "./record-identity.schema";
import { EventViaSchema } from "@/core/types/event-via";

export const RECORD_EVENT_KINDS = [
  "record.created",
  "record.updated",
  "record.deleted",
  "record.restored",
  "record.deletedPermanently",
] as const;
export const RecordEventKindSchema = z.enum(RECORD_EVENT_KINDS);
export type RecordEventKind = z.infer<typeof RecordEventKindSchema>;

const RecordHistoryPublicationSchema = z.object({ fieldId: z.uuid(), dependencyHash: z.string() }).strict();

const RecordHistoryValueTypeSchema = z
  .enum([...RecordValueTypeSchema.options, "phone", "email"])
  .describe(
    "The field's value type when the change happened; phone and email only in history of retired phone and email fields.",
  );

const RecordHistoryValueSchema = z
  .object({
    fieldId: z.uuid(),
    label: z.string(),
    valueType: RecordHistoryValueTypeSchema,
    format: RecordFieldSchema.shape.format,
    options: RecordFieldSchema.shape.options.default([]),
    value: CalculatedValueSchema,
    files: z
      .array(z.object({ id: z.uuid(), name: z.string() }).strict())
      .optional()
      .describe("Names of the files a file value held when the change happened."),
    sources: z.array(RecordRefSchema),
    publications: z.array(RecordHistoryPublicationSchema),
    publishedSummary: z.boolean(),
    dependencyHash: z.string(),
  })
  .strict();

const RecordHistoryIdentitySchema = RecordIdentitySchema.pick({
  id: true,
  provider: true,
  value: true,
  messagingId: true,
  displayName: true,
  profileUrl: true,
});

const RecordHistorySnapshotSchema = z
  .object({
    version: z.number().int().positive(),
    assignedUserIds: z.array(z.uuid()),
    values: z.array(RecordHistoryValueSchema),
    identities: z.array(RecordHistoryIdentitySchema),
  })
  .strict();

const RecordEventLinkSchema = z
  .object({
    relationId: z.uuid(),
    source: RecordRefSchema,
    target: RecordRefSchema,
    before: z.boolean(),
    after: z.boolean(),
  })
  .strict();

export const RecordJournalEntrySchema = z
  .object({
    ref: RecordRefSchema,
    before: RecordHistorySnapshotSchema.nullable(),
    links: z.array(RecordEventLinkSchema),
  })
  .strict();

const RecordEventCauseSchema = z
  .object({
    kind: z.enum(["mutation", "configuration", "system"]),
    operationId: z.uuid().optional(),
    routineDepth: z.number().int().nonnegative().optional(),
    ruleChain: z.array(z.uuid()).max(5).optional(),
    untrustedOrigin: z
      .literal(true)
      .optional()
      .describe(
        "Present when an agent run wrote the record and its instruction carried text from outside the workspace.",
      ),
  })
  .strict();

const RecordConfirmationBaseSchema = z.object({
  at: z.iso.datetime().describe("When the person used the passkey; it stands for changes of the next 15 minutes."),
  userId: z.uuid().describe("The member who used the passkey."),
  passkeyId: z.uuid().describe("The passkey that was used."),
});

const RecordConfirmationSchema = RecordConfirmationBaseSchema.extend({
  choices: z.array(z.object({ fieldId: z.uuid(), optionId: z.string() }).strict()),
}).strict();

const RecordConfirmationMarkSchema = RecordConfirmationBaseSchema.extend({
  fieldIds: z.array(z.uuid()).describe("The fields whose new value was confirmed."),
})
  .strict()
  .describe(
    "Present when a person confirmed this change in the app with a passkey. Only the app sets it: a change through the API, an MCP client, an import, a form, an incoming webhook or an automation never carries it.",
  );

export const RecordOperationCauseSchema = RecordEventCauseSchema.extend({
  via: EventViaSchema.optional(),
  confirmation: RecordConfirmationSchema.optional(),
}).strict();

export const RecordEventPayloadSchema = z
  .object({
    ref: RecordRefSchema,
    schemaRevision: z.number().int().positive(),
    cause: RecordEventCauseSchema,
    beforeVersion: z.number().int().positive().nullable(),
    afterVersion: z.number().int().positive().nullable(),
    changedFieldIds: z.array(z.uuid()),
    fields: z.array(
      z.object({
        fieldId: z.uuid(),
        before: RecordHistoryValueSchema.nullable(),
        after: RecordHistoryValueSchema.nullable(),
      }),
    ),
    assignments: z.object({ before: z.array(z.uuid()), after: z.array(z.uuid()) }).nullable(),
    identities: z
      .object({ before: z.array(RecordHistoryIdentitySchema), after: z.array(RecordHistoryIdentitySchema) })
      .nullable(),
    links: z.array(RecordEventLinkSchema),
    confirmation: RecordConfirmationMarkSchema.optional(),
  })
  .strict();

export type RecordConfirmation = z.infer<typeof RecordConfirmationSchema>;
export type RecordConfirmationMark = z.infer<typeof RecordConfirmationMarkSchema>;
export type RecordHistoryValue = z.infer<typeof RecordHistoryValueSchema>;
export type RecordHistorySnapshot = z.infer<typeof RecordHistorySnapshotSchema>;
export type RecordJournalEntry = z.infer<typeof RecordJournalEntrySchema>;
export type RecordEventPayload = z.infer<typeof RecordEventPayloadSchema>;
export type RecordOperationCause = z.infer<typeof RecordOperationCauseSchema>;

export const RecordHistoryDisplayValueSchema = RecordHistoryValueSchema.pick({
  fieldId: true,
  label: true,
  valueType: true,
  format: true,
  options: true,
  value: true,
  files: true,
});
export const RecordHistoryChangesSchema = RecordEventPayloadSchema.pick({
  ref: true,
  schemaRevision: true,
  beforeVersion: true,
  afterVersion: true,
  assignments: true,
  identities: true,
  links: true,
  confirmation: true,
}).extend({
  related: z
    .array(
      z
        .object({
          label: z.string(),
          before: z.array(z.object({ ref: RecordRefSchema, title: z.string() }).strict()),
          after: z.array(z.object({ ref: RecordRefSchema, title: z.string() }).strict()),
        })
        .strict(),
    )
    .default([]),
  fields: z.array(
    z.object({
      fieldId: z.uuid(),
      image: z.boolean().optional().describe("True when the field holds the record's avatar picture"),
      before: RecordHistoryDisplayValueSchema.nullable(),
      after: RecordHistoryDisplayValueSchema.nullable(),
    }),
  ),
});
