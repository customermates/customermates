import { describe, expect, expectTypeOf, it } from "vitest";

import type { z } from "zod";

import { DomainEvent, type DomainEventMap } from "@/features/event/domain-events";
import { WebhookEventSchema } from "../webhook.schema";
import { generateOpenApiSpec } from "@/core/openapi/openapi-spec";
import type {
  WebhookMessagingCalendarChangedSchema,
  WebhookMessagingCalendarEventChangedSchema,
  WebhookMessagingChatDeletedSchema,
  WebhookMessagingChatUpdatedSchema,
  WebhookMessagingEmailDeletedSchema,
  WebhookMessagingEmailReceivedSchema,
  WebhookMessagingMessageDeletedSchema,
  WebhookMessagingMessageReactionSchema,
  WebhookMessagingMessageReceivedSchema,
  WebhookMessagingMessageUpdatedSchema,
  WebhookMessagingRelationCreatedSchema,
} from "@/ee/messaging/webhooks/messaging-webhooks.openapi";

type SchemaObject = {
  $ref?: string;
  const?: string;
  enum?: string[];
  properties?: Record<string, SchemaObject>;
};

function documentedWebhookSchemas() {
  const document = generateOpenApiSpec() as {
    webhooks?: Record<
      string,
      {
        post?: {
          requestBody?: { content?: Record<string, { schema?: SchemaObject }> };
        };
      }
    >;
    components?: { schemas?: Record<string, SchemaObject> };
  };

  const resolve = (schema: SchemaObject | undefined): SchemaObject | undefined => {
    if (!schema?.$ref) return schema;

    return document.components?.schemas?.[schema.$ref.replace("#/components/schemas/", "")];
  };

  return Object.entries(document.webhooks ?? {}).map(([key, entry]) => ({
    key,
    schema: resolve(entry.post?.requestBody?.content?.["application/json"]?.schema),
  }));
}

describe("webhook OpenAPI coverage", () => {
  it.each([DomainEvent.LEGAL_NOTICE_SENT, DomainEvent.LEGAL_DOCUMENTS_ACCEPTED])(
    "does not expose the internal %s audit event as a customer webhook",
    (event) => {
      expect(WebhookEventSchema.safeParse(event).success).toBe(false);
    },
  );

  it("documents exactly the subscribable events", () => {
    const documented = documentedWebhookSchemas().map(({ key, schema }) => {
      const event = schema?.properties?.event;
      return event?.const ?? event?.enum?.[0] ?? `<missing event literal for ${key}>`;
    });

    expect(documented.sort()).toEqual([...WebhookEventSchema.options].sort());
  });

  it("documents the delivery envelope for every event", () => {
    for (const { key, schema } of documentedWebhookSchemas()) {
      expect(Object.keys(schema?.properties ?? {}), key).toEqual([
        "event",
        "id",
        "timestamp",
        "companyId",
        "actorId",
        "data",
      ]);
      expect(schema?.properties?.timestamp, key).toMatchObject({
        type: "string",
        format: "date-time",
      });
    }
  });

  type MessagingData<E extends DomainEvent> = {
    [K in keyof ({ entityId: string } & DomainEventMap[E]["payload"])]: ({
      entityId: string;
    } & DomainEventMap[E]["payload"])[K];
  };

  it("locks the messaging payload schemas to DomainEventMap", () => {
    expectTypeOf<z.infer<typeof WebhookMessagingMessageReceivedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_MESSAGE_RECEIVED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingMessageUpdatedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_MESSAGE_UPDATED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingMessageDeletedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_MESSAGE_DELETED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingMessageReactionSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_MESSAGE_REACTION>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingEmailReceivedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_EMAIL_RECEIVED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingEmailDeletedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_EMAIL_DELETED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingChatUpdatedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_CHAT_UPDATED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingChatDeletedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_CHAT_DELETED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingCalendarChangedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_CALENDAR_CHANGED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingCalendarEventChangedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_CALENDAR_EVENT_CHANGED>
    >();
    expectTypeOf<z.infer<typeof WebhookMessagingRelationCreatedSchema>["data"]>().toEqualTypeOf<
      MessagingData<DomainEvent.MESSAGING_RELATION_CREATED>
    >();
  });
});
