import { describe, it, expect, vi, beforeEach } from "vitest";
import z from "zod";
import { createMockUser } from "@/tests/helpers/mock-user";
import {
  MOCK_ENV_MODULE,
  createMockDiModule,
  MOCK_ZOD_MODULE,
  MOCK_PRISMA_DB_MODULE,
} from "@/tests/helpers/interactor-test-setup";

const mockUser = createMockUser();

vi.mock("@/env", () => MOCK_ENV_MODULE);
vi.mock("@/core/di", () => createMockDiModule(() => mockUser));
vi.mock("@/core/validation/zod-error-map-server", () => MOCK_ZOD_MODULE);
vi.mock("@/prisma/db", () => MOCK_PRISMA_DB_MODULE);
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(Object.assign((key: string) => key, { raw: (key: string) => key })),
}));

import { UpsertWebhookInteractor, UpsertWebhookSchema } from "../upsert-webhook.interactor";
import { DeleteWebhookInteractor } from "../delete-webhook.interactor";
import { DomainEvent } from "@/features/event/domain-events";
import { ValidateWebhookIdsInteractor } from "@/core/validation/validators/validate-webhook-ids.interactor";
import { CustomErrorCode } from "@/core/validation/validation.types";
import { getWebhookRepo } from "@/core/di";
import { WEBHOOK_URL_MAX_CHARS } from "../webhook.schema";
import { GetWebhookEventOptionsInteractor } from "../get-webhook-event-options.interactor";
import { WEBHOOK_EVENTS } from "../webhook-event-registry";
import { webhookEventData } from "../webhook-event-access";

const WEBHOOK_ID = "00000000-0000-4000-8000-000000000001";

function readerOf(
  readable: {
    system?: readonly string[];
    systemOwnOnly?: readonly string[];
    types?: readonly string[];
    allRecordsOfEveryList?: boolean;
  } | null,
) {
  return {
    readerAccess: vi.fn().mockResolvedValue(
      readable && {
        readsEveryList: false,
        readsAllRecordsOfEveryList: readable.allRecordsOfEveryList ?? false,
        canReadSystem: (resource: string) =>
          [...(readable.system ?? []), ...(readable.systemOwnOnly ?? [])].includes(resource),
        readsAllOfSystem: (resource: string) => (readable.system ?? []).includes(resource),
        readableTypeIds: new Set(readable.types ?? []),
      },
    ),
  };
}

const READS_EVERYTHING = readerOf({
  system: ["inboxMessages", "routines"],
  types: ["type-1"],
  allRecordsOfEveryList: true,
});

describe("UpsertWebhookSchema", () => {
  it.each([
    [
      {},
      [
        { error: CustomErrorCode.invalidUrl, path: ["url"] },
        { error: CustomErrorCode.webhookEventsRequired, path: ["events"] },
      ],
    ],
    [{ url: "https://example.com/webhook" }, [{ error: CustomErrorCode.webhookEventsRequired, path: ["events"] }]],
    [{ events: ["messaging.message.received"] }, [{ error: CustomErrorCode.invalidUrl, path: ["url"] }]],
    [
      { url: "https://example.com/webhook", events: [] },
      [{ error: CustomErrorCode.webhookEventsRequired, path: ["events"] }],
    ],
    [
      { url: "", events: [] },
      [
        { error: undefined, path: ["url"] },
        { error: CustomErrorCode.webhookEventsRequired, path: ["events"] },
      ],
    ],
  ])("uses field-specific coded errors for an incomplete create payload", (input, expectedIssues) => {
    const result = UpsertWebhookSchema.safeParse(input);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.map((issue) => ({
          error: issue.code === "custom" ? issue.params?.error : undefined,
          path: issue.path,
        })),
      ).toEqual(expectedIssues);
    }
  });

  it("accepts a complete create payload", () => {
    expect(
      UpsertWebhookSchema.safeParse({
        url: "https://example.com/webhook",
        events: ["messaging.message.received"],
      }).success,
    ).toBe(true);
  });

  it.each(["create", "update"])("enforces the webhook URL length boundary on %s", (mode) => {
    const prefix = "https://example.test/";
    const url = prefix + "a".repeat(WEBHOOK_URL_MAX_CHARS - prefix.length);
    const input = mode === "create" ? { events: ["messaging.message.received"] } : { id: WEBHOOK_ID };
    expect(UpsertWebhookSchema.safeParse({ ...input, url }).success).toBe(true);
    const result = UpsertWebhookSchema.safeParse({ ...input, url: url + "a" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["url"],
          params: { error: CustomErrorCode.webhookUrlTooLong, maximum: WEBHOOK_URL_MAX_CHARS },
        }),
      );
    }
  });

  it.each([
    "mailto:ops@example.com",
    "tel:+491234567",
    "http://user:pass@example.com/hook",
    "https://user@example.com/hook",
  ])("rejects undeliverable endpoint %s on create and update", (url) => {
    for (const input of [
      { url, events: ["messaging.message.received"] },
      { id: WEBHOOK_ID, url },
    ]) {
      const result = UpsertWebhookSchema.safeParse(input);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: ["url"], params: { error: CustomErrorCode.webhookEndpointInvalid } }),
          ]),
        );
      }
    }
  });

  it("accepts a plain loopback HTTP endpoint", () => {
    expect(
      UpsertWebhookSchema.safeParse({ url: "http://127.0.0.1:4697/control", events: ["messaging.message.received"] })
        .success,
    ).toBe(true);
  });

  it("rejects retired type-specific record events for new subscriptions", () => {
    expect(
      UpsertWebhookSchema.safeParse({ url: "https://example.com/webhook", events: ["contact.created"] }).success,
    ).toBe(false);
    expect(
      UpsertWebhookSchema.safeParse({
        url: "https://example.com/webhook",
        events: ["record.created"],
        expectedSchemaRevision: 0,
      }).success,
    ).toBe(true);
  });

  it("names expectedSchemaRevision when a new subscription to record events omits it", () => {
    const parsed = UpsertWebhookSchema.safeParse({ url: "https://example.com/webhook", events: ["record.created"] });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({
        path: ["expectedSchemaRevision"],
        params: expect.objectContaining({ error: CustomErrorCode.mustNotBeBlank }),
      }),
    ]);
    expect(
      UpsertWebhookSchema.safeParse({ url: "https://example.com/webhook", events: ["messaging.message.received"] })
        .success,
    ).toBe(true);
  });

  it("preserves the event minimum in generated schemas", () => {
    const schema = z.toJSONSchema(UpsertWebhookSchema) as {
      properties?: { events?: { minItems?: number } };
    };

    expect(schema.properties?.events?.minItems).toBe(1);
  });
});

function makeWebhookDto(overrides: Record<string, unknown> = {}) {
  return {
    id: WEBHOOK_ID,
    url: "https://example.com/webhook",
    description: null,
    events: ["messaging.message.received"],
    secret: null,
    headers: null,
    bodyTemplate: null,
    enabled: true,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  };
}

describe("UpsertWebhookInteractor (create)", () => {
  let mockRepo: any;
  let mockEventService: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockRepo = {
      upsertWebhookOrThrow: vi.fn().mockResolvedValue(makeWebhookDto()),
      getWebhookByIdOrThrow: vi.fn().mockResolvedValue(makeWebhookDto()),
      getWebhookById: vi.fn().mockResolvedValue(makeWebhookDto()),
    };
    mockEventService = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
  });

  function createInteractor() {
    return new UpsertWebhookInteractor(
      mockRepo,
      mockEventService,
      new ValidateWebhookIdsInteractor(getWebhookRepo()),
      READS_EVERYTHING,
    );
  }

  it("never publishes the secret or header values in the event payload", async () => {
    const withCredentials = makeWebhookDto({
      secret: "super-secret",
      headers: { Authorization: "Bearer leaked-if-published", "X-Trace": "t" },
    });
    mockRepo.upsertWebhookOrThrow = vi.fn().mockResolvedValue(withCredentials);

    const interactor = createInteractor();
    await interactor.invoke({
      url: "https://example.com/webhook",
      events: ["messaging.message.received"],
      enabled: true,
    });

    const [, event] = mockEventService.publish.mock.calls[0];
    const serialised = JSON.stringify(event.payload);

    expect(serialised).not.toContain("super-secret");
    expect(serialised).not.toContain("Bearer leaked-if-published");
    expect(event.payload).not.toHaveProperty("secret");
    expect(event.payload).not.toHaveProperty("headers");
    expect(event.payload.hasSecret).toBe(true);
    expect(event.payload.headerNames).toEqual(["Authorization", "X-Trace"]);
  });

  it("publishes WEBHOOK_CREATED event when no id is provided", async () => {
    const interactor = createInteractor();
    await interactor.invoke({
      url: "https://example.com/webhook",
      events: ["messaging.message.received"],
      enabled: true,
    });

    expect(mockEventService.publish).toHaveBeenCalledWith(
      DomainEvent.WEBHOOK_CREATED,
      expect.objectContaining({
        entityId: WEBHOOK_ID,
        payload: expect.objectContaining({ id: WEBHOOK_ID }),
      }),
    );
  });

  it("returns { ok: true, data: webhook }", async () => {
    const interactor = createInteractor();
    const result: any = await interactor.invoke({
      url: "https://example.com/webhook",
      events: ["messaging.message.received"],
      enabled: true,
    });

    expect(result.ok).toBe(true);
    expect(result.data).toEqual(expect.objectContaining({ id: WEBHOOK_ID }));
  });
});

describe("UpsertWebhookInteractor (update)", () => {
  let mockRepo: any;
  let mockEventService: any;

  const previousWebhook = makeWebhookDto();
  const updatedWebhook = makeWebhookDto({ url: "https://example.com/webhook-v2", updatedAt: new Date("2025-02-01") });

  beforeEach(() => {
    vi.clearAllMocks();

    mockRepo = {
      upsertWebhookOrThrow: vi.fn().mockResolvedValue(updatedWebhook),
      getWebhookByIdOrThrow: vi.fn().mockResolvedValue(previousWebhook),
      getWebhookById: vi.fn().mockResolvedValue(previousWebhook),
    };
    mockEventService = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
  });

  function createInteractor() {
    return new UpsertWebhookInteractor(
      mockRepo,
      mockEventService,
      new ValidateWebhookIdsInteractor(getWebhookRepo()),
      READS_EVERYTHING,
    );
  }

  it.each([
    ["headers added to a webhook already on http", { id: WEBHOOK_ID, headers: { Authorization: "Bearer x" } }],
    ["url downgraded to http while headers are stored", { id: WEBHOOK_ID, url: "http://example.com/webhook" }],
  ])("refuses %s", async (_label, input) => {
    const stored = makeWebhookDto({
      url: "http://example.com/webhook",
      headers: { Authorization: "Bearer stored" },
    });
    mockRepo.getWebhookById = vi.fn().mockResolvedValue(stored);
    mockRepo.getWebhookByIdOrThrow = vi.fn().mockResolvedValue(stored);

    const interactor = createInteractor();
    const result: any = await interactor.invoke(input as never);

    expect(result.ok).toBe(false);
    expect(mockRepo.upsertWebhookOrThrow).not.toHaveBeenCalled();
  });

  it("publishes WEBHOOK_UPDATED event when id is provided", async () => {
    const interactor = createInteractor();
    await interactor.invoke({
      id: WEBHOOK_ID,
      url: "https://example.com/webhook-v2",
      events: ["messaging.message.received"],
      enabled: true,
    });

    expect(mockEventService.publish).toHaveBeenCalledWith(
      DomainEvent.WEBHOOK_UPDATED,
      expect.objectContaining({
        entityId: WEBHOOK_ID,
        payload: expect.objectContaining({
          webhook: expect.objectContaining({ id: WEBHOOK_ID }),
          changes: expect.any(Object),
        }),
      }),
    );
  });
});

describe("UpsertWebhookInteractor (credential changes)", () => {
  const credentialed = makeWebhookDto({
    secret: "old-signing-secret",
    headers: { Authorization: "Bearer old-token", "X-Trace": "same" },
  });

  async function publishedChanges(next: ReturnType<typeof makeWebhookDto>, input: Record<string, unknown>) {
    const mockEventService = { publish: vi.fn().mockResolvedValue(undefined) };
    const mockRepo = {
      upsertWebhookOrThrow: vi.fn().mockResolvedValue(next),
      getWebhookByIdOrThrow: vi.fn().mockResolvedValue(credentialed),
      getWebhookById: vi.fn().mockResolvedValue(credentialed),
    };
    const interactor = new UpsertWebhookInteractor(
      mockRepo as never,
      mockEventService as never,
      new ValidateWebhookIdsInteractor(getWebhookRepo()),
      READS_EVERYTHING,
    );

    await interactor.invoke({ id: WEBHOOK_ID, ...input });

    const [event, data] = mockEventService.publish.mock.calls[0];
    expect(event).toBe(DomainEvent.WEBHOOK_UPDATED);

    return data.payload as { changes: Record<string, { previous: unknown; current: unknown }> };
  }

  it("records a rotated secret as a masked change", async () => {
    const payload = await publishedChanges(makeWebhookDto({ ...credentialed, secret: "new-signing-secret" }), {
      secret: "new-signing-secret",
    });

    expect(payload.changes).toEqual({ secret: { previous: "********", current: "********" } });
    expect(JSON.stringify(payload)).not.toContain("signing-secret");
  });

  it("records a changed header value under its name with both values masked", async () => {
    const payload = await publishedChanges(
      makeWebhookDto({ ...credentialed, headers: { Authorization: "Bearer new-token", "X-Trace": "same" } }),
      { headers: { Authorization: "Bearer new-token", "X-Trace": "same" } },
    );

    expect(payload.changes).toEqual({
      headers: { previous: { Authorization: "********" }, current: { Authorization: "********" } },
    });
    expect(JSON.stringify(payload)).not.toContain("token");
  });

  it("still yields no changes for a save that changed nothing", async () => {
    const payload = await publishedChanges(makeWebhookDto({ ...credentialed }), { enabled: true });

    expect(payload.changes).toEqual({});
  });
});

describe("UpsertWebhookInteractor (read access to the data the events send)", () => {
  function setup(reader: ReturnType<typeof readerOf>, stored = makeWebhookDto()) {
    const repo = {
      upsertWebhookOrThrow: vi.fn().mockResolvedValue(stored),
      getWebhookByIdOrThrow: vi.fn().mockResolvedValue(stored),
      getWebhookById: vi.fn().mockResolvedValue(stored),
    };
    const interactor = new UpsertWebhookInteractor(
      repo as never,
      { publish: vi.fn().mockResolvedValue(undefined) } as never,
      new ValidateWebhookIdsInteractor(getWebhookRepo()),
      reader,
    );
    return { repo, interactor };
  }

  function expectRefused(result: any, path: Array<string | number>) {
    expect(result.ok).toBe(false);
    expect(result.error.issues[0]).toMatchObject({
      path,
      params: { error: CustomErrorCode.permissionDenied, kind: "authorization" },
    });
  }

  it.each([
    ["messaging events without inbox read access", ["messaging.message.received"], { types: ["type-1"] }, 0],
    ["booking events without inbox read access", ["booking.changed"], { types: ["type-1"] }, 0],
    ["rule events without routine read access", ["automation.rule.fired"], { system: ["inboxMessages"] }, 0],
    [
      "record events when no list is readable",
      ["messaging.message.received", "record.created"],
      { system: ["inboxMessages"] },
      1,
    ],
    ["form submissions when no list is readable", ["form.submitted"], { system: ["inboxMessages", "routines"] }, 0],
    [
      "incoming webhook calls when no list is readable",
      ["webhook.received"],
      { system: ["inboxMessages", "routines"] },
      0,
    ],
  ])("refuses a new webhook for %s", async (_label, events, readable, index) => {
    const { repo, interactor } = setup(readerOf(readable));

    const result = await interactor.invoke({
      url: "https://example.com/webhook",
      events: events as never,
      expectedSchemaRevision: 0,
    });

    expectRefused(result, ["events", index]);
    expect(repo.upsertWebhookOrThrow).not.toHaveBeenCalled();
  });

  it("refuses every event when the member is no longer active", async () => {
    const { repo, interactor } = setup(readerOf(null));

    const result = await interactor.invoke({ url: "https://example.com/webhook", events: ["form.submitted"] });

    expectRefused(result, ["events", 0]);
    expect(repo.upsertWebhookOrThrow).not.toHaveBeenCalled();
  });

  it("refuses changing the address of a webhook whose kept events the member may not read", async () => {
    const { repo, interactor } = setup(readerOf({ types: ["type-1"] }));

    const result = await interactor.invoke({ id: WEBHOOK_ID, url: "https://example.com/elsewhere" });

    expectRefused(result, ["events"]);
    expect(repo.upsertWebhookOrThrow).not.toHaveBeenCalled();
  });

  it.each([
    [
      "inbox events with read access to their own inbox only",
      { systemOwnOnly: ["inboxMessages"] },
      "messaging.message.received",
    ],
    ["form submissions with read access to one list only", { types: ["type-1"] }, "form.submitted"],
    ["incoming webhook calls with read access to one list only", { types: ["type-1"] }, "webhook.received"],
  ] as const)(
    "refuses %s, since their payloads come from data the member cannot fully read",
    async (_label, readable, event) => {
      const { repo, interactor } = setup(readerOf(readable));

      const result: any = await interactor.invoke({ url: "https://example.com/webhook", events: [event] });

      expectRefused(result, ["events", 0]);
      expect(repo.upsertWebhookOrThrow).not.toHaveBeenCalled();
    },
  );

  it("lets a member who reads every list subscribe to record events before any list exists", async () => {
    const reader = readerOf({ types: [] });
    reader.readerAccess.mockResolvedValue({
      readsEveryList: true,
      readsAllRecordsOfEveryList: true,
      canReadSystem: () => false,
      readsAllOfSystem: () => false,
      readableTypeIds: new Set<string>(),
    });
    const { repo, interactor } = setup(reader);

    const result: any = await interactor.invoke({
      url: "https://example.com/webhook",
      events: ["record.created"],
      expectedSchemaRevision: 0,
    });

    expect(result.ok).toBe(true);
    expect(repo.upsertWebhookOrThrow).toHaveBeenCalledOnce();
  });

  it("saves events whose data the member may read", async () => {
    const { repo, interactor } = setup(
      readerOf({ system: ["routines", "inboxMessages"], types: ["type-1"], allRecordsOfEveryList: true }),
    );

    const result: any = await interactor.invoke({
      url: "https://example.com/webhook",
      events: [
        "record.created",
        "form.submitted",
        "webhook.received",
        "automation.rule.fired",
        "messaging.message.received",
      ],
      expectedSchemaRevision: 0,
    });

    expect(result.ok).toBe(true);
    expect(repo.upsertWebhookOrThrow).toHaveBeenCalledOnce();
  });
});

describe("DeleteWebhookInteractor", () => {
  let mockRepo: any;
  let mockEventService: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockRepo = {
      deleteWebhookOrThrow: vi.fn().mockResolvedValue(makeWebhookDto()),
    };
    mockEventService = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
  });

  function createInteractor() {
    return new DeleteWebhookInteractor(mockRepo, mockEventService, new ValidateWebhookIdsInteractor(getWebhookRepo()));
  }

  it("publishes WEBHOOK_DELETED event", async () => {
    const interactor = createInteractor();
    await interactor.invoke({ id: WEBHOOK_ID });

    expect(mockEventService.publish).toHaveBeenCalledWith(
      DomainEvent.WEBHOOK_DELETED,
      expect.objectContaining({
        entityId: WEBHOOK_ID,
        payload: expect.objectContaining({ id: WEBHOOK_ID }),
      }),
    );
  });

  it("returns { ok: true, data: id }", async () => {
    const interactor = createInteractor();
    const result: any = await interactor.invoke({ id: WEBHOOK_ID });

    expect(result.ok).toBe(true);
    expect(result.data).toBe(WEBHOOK_ID);
  });
});

describe("webhook targets stay strict about relative values", () => {
  it.each([["/evil"], ["//attacker.example/hook"], ["/"]])(
    "rejects the relative target %j on the url field instead of resolving it to another host",
    (url) => {
      const result = UpsertWebhookSchema.safeParse({ url, events: ["messaging.message.received"] });

      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.error.issues.map((issue) => issue.path)).toEqual([["url"]]);
    },
  );

  it("still accepts a bare host and normalises it to https", () => {
    const result = UpsertWebhookSchema.safeParse({
      url: "receiver.example/hook",
      events: ["messaging.message.received"],
    });

    expect(result).toMatchObject({ success: true, data: { url: "https://receiver.example/hook" } });
  });
});

describe("GetWebhookEventOptionsInteractor", () => {
  it("returns every event the member may subscribe to as a validated list", async () => {
    const result = await new GetWebhookEventOptionsInteractor(READS_EVERYTHING).invoke({});

    expect(result).toEqual({ ok: true, data: [...WEBHOOK_EVENTS] });
  });

  it("returns only the inbox events to a member who reads the inbox and no list", async () => {
    const result = await new GetWebhookEventOptionsInteractor(readerOf({ system: ["inboxMessages"] })).invoke({});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.length).toBeGreaterThan(0);
    expect(result.data.every((event) => webhookEventData(event) === "inboxMessages")).toBe(true);
  });

  it("returns no events to a member who is no longer active", async () => {
    const result = await new GetWebhookEventOptionsInteractor(readerOf(null)).invoke({});

    expect(result).toEqual({ ok: true, data: [] });
  });
});
