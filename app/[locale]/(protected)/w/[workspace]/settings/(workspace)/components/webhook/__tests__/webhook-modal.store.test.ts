import type { RootStore } from "@/core/stores/root.store";

import { beforeEach, describe, expect, it, vi } from "vitest";

const companyActions = vi.hoisted(() => ({
  deleteWebhookAction: vi.fn(),
  upsertWebhookAction: vi.fn(),
  getRecordModelAction: vi.fn(),
  getWebhookEventOptionsAction: vi.fn(),
}));

const captureApplicationError = vi.hoisted(() => vi.fn());

vi.mock("@/core/errors/report-application-error", () => ({ captureApplicationError, reportApplicationError: vi.fn() }));
vi.mock("../../../actions", () => companyActions);
vi.mock("@/app/[locale]/(protected)/w/[workspace]/records/actions", () => companyActions);

import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { WebhookModalStore } from "../webhook-modal.store";

const NEW_WEBHOOK = {
  url: "",
  description: undefined,
  events: [],
  secret: undefined,
  headers: "",
  bodyTemplate: undefined,
  enabled: true,
};

const SAVED_WEBHOOK = {
  id: "30000000-0000-4000-8000-000000000001",
  url: "https://hooks.example.com/customermates",
  description: undefined,
  events: ["messaging.message.received" as const],
  secret: "saved-secret",
  headers: "",
  bodyTemplate: '{"text": "{{event}}"}',
  enabled: true,
};

const MEMBER_ID = "30000000-0000-4000-8000-000000000002";
const OTHER_MEMBER_ID = "30000000-0000-4000-8000-000000000003";

function makeStore(user = { id: MEMBER_ID, role: { isSystemRole: false } }, can = true) {
  const rootStore = {
    registerModalStore: vi.fn(),
    userStore: { user, can: () => can },
    webhooksStore: { upsertItem: vi.fn(), removeItem: vi.fn() },
  } as unknown as RootStore;

  return new WebhookModalStore(rootStore);
}

function submittedPayload() {
  return companyActions.upsertWebhookAction.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  companyActions.upsertWebhookAction.mockResolvedValue({ ok: true, data: { id: SAVED_WEBHOOK.id } });
});

describe("WebhookModalStore submit", () => {
  it("saves a new webhook without a secret or template after they were typed into and cleared", async () => {
    const store = makeStore();
    store.openWith(NEW_WEBHOOK);
    store.onChange("url", "https://hooks.example.com/new");
    store.onChange("events", ["messaging.message.received"]);
    store.onChange("secret", "abc");
    store.onChange("secret", "");
    store.onChange("bodyTemplate", '{"a": 1}');
    store.onChange("bodyTemplate", "  ");

    await store.onSubmit();

    const payload = submittedPayload();
    expect(payload).toMatchObject({ url: "https://hooks.example.com/new", events: ["messaging.message.received"] });
    expect(payload.secret).toBeUndefined();
    expect(payload.bodyTemplate).toBeUndefined();
    expect(store.isOpen).toBe(false);
  });

  it("adds a new webhook after editing one with record sources and a pause without carrying either over", async () => {
    const store = makeStore();
    store.openWith({
      ...SAVED_WEBHOOK,
      events: ["record.created"],
      recordSources: [
        {
          query: { typeId: presetId(COMPANY_ID, "service"), filters: [], relationships: [] },
          changedFieldIds: [],
          events: ["record.created"],
        },
      ],
      recordOwnerUserId: MEMBER_ID,
      pausedReason: "triggerFieldDeleted",
    });
    store.close();

    store.add();

    expect(store.form.id).toBeUndefined();
    expect(store.form.recordSources).toBeNull();
    expect(store.form.recordTrigger).toBeNull();
    expect(store.form.recordOwnerUserId).toBeUndefined();
    expect(store.form.pausedReason).toBeNull();
    expect(store.form.secret).toBeUndefined();
    expect(store.form.url).toBe("");
    store.onChange("url", "https://hooks.example.com/new");
    store.onChange("events", ["messaging.message.received"]);
    await store.onSubmit();
    expect(submittedPayload()).toMatchObject({ recordSources: null });
    expect(submittedPayload().id).toBeUndefined();
  });

  it("keeps sending a typed secret and template unchanged", async () => {
    const store = makeStore();
    store.openWith(NEW_WEBHOOK);
    store.onChange("secret", "abc");
    store.onChange("bodyTemplate", '{"a": 1}');

    await store.onSubmit();

    expect(submittedPayload()).toMatchObject({ secret: "abc", bodyTemplate: '{"a": 1}' });
  });

  it("still sends an emptied saved secret or template, which the dialog cannot remove", async () => {
    const store = makeStore();
    store.openWith(SAVED_WEBHOOK);
    store.onChange("secret", "");
    store.onChange("bodyTemplate", "");

    await store.onSubmit();

    expect(submittedPayload()).toMatchObject({ id: SAVED_WEBHOOK.id, secret: "", bodyTemplate: "" });
  });
});

describe("WebhookModalStore delete", () => {
  it("deletes a listed webhook by id without opening the editor", async () => {
    const store = makeStore();
    companyActions.deleteWebhookAction.mockResolvedValue({ ok: true, data: SAVED_WEBHOOK.id });

    await expect(store.deleteById(SAVED_WEBHOOK.id)).resolves.toBe(true);

    expect(companyActions.deleteWebhookAction).toHaveBeenCalledExactlyOnceWith({ id: SAVED_WEBHOOK.id });
    expect(store.rootStore.webhooksStore.removeItem).toHaveBeenCalledExactlyOnceWith(SAVED_WEBHOOK.id);
    expect(store.isOpen).toBe(false);
  });

  it("keeps a webhook listed when its deletion is refused", async () => {
    const store = makeStore();
    companyActions.deleteWebhookAction.mockResolvedValue({ ok: false, error: { errors: ["Refused"] } });

    await expect(store.deleteById(SAVED_WEBHOOK.id)).resolves.toBe(false);

    expect(store.rootStore.webhooksStore.removeItem).not.toHaveBeenCalled();
  });

  it("closes the editor after deleting the webhook it shows", async () => {
    const store = makeStore();
    companyActions.deleteWebhookAction.mockResolvedValue({ ok: true, data: SAVED_WEBHOOK.id });
    store.openWith(SAVED_WEBHOOK);

    await expect(store.delete()).resolves.toBe(true);

    expect(companyActions.deleteWebhookAction).toHaveBeenCalledExactlyOnceWith({ id: SAVED_WEBHOOK.id });
    expect(store.isOpen).toBe(false);
    expect(store.isLoading).toBe(false);
  });

  it.each([
    ["a webhook without record events", { id: MEMBER_ID, role: { isSystemRole: false } }, null, true],
    ["the member's own record webhook", { id: MEMBER_ID, role: { isSystemRole: false } }, MEMBER_ID, true],
    ["another member's record webhook", { id: MEMBER_ID, role: { isSystemRole: false } }, OTHER_MEMBER_ID, false],
    [
      "another member's record webhook as administrator",
      { id: MEMBER_ID, role: { isSystemRole: true } },
      OTHER_MEMBER_ID,
      true,
    ],
  ])("decides record access ownership for %s", (_label, user, recordOwnerUserId, owns) => {
    expect(makeStore(user).ownsRecordAccessOf({ recordOwnerUserId })).toBe(owns);
  });

  it.each([
    ["triggerFieldDeleted" as const, MEMBER_ID, "chooseTrigger"],
    ["ownerInactive" as const, undefined, "takeOver"],
    ["ownerAccessLost" as const, MEMBER_ID, "takeOver"],
    ["triggerFieldDeleted" as const, OTHER_MEMBER_ID, "askAdmin"],
    ["ownerInactive" as const, OTHER_MEMBER_ID, "askAdmin"],
    ["ownerAccessLost" as const, OTHER_MEMBER_ID, "askAdmin"],
    [null, OTHER_MEMBER_ID, null],
  ])("for the pause %s of a webhook of %s the next step is %s", (pausedReason, recordOwnerUserId, nextStep) => {
    const store = makeStore();
    store.openWith({ ...SAVED_WEBHOOK, enabled: false, pausedReason, recordOwnerUserId });

    expect(store.pausedNextStep).toBe(nextStep);
  });

  it.each([
    [
      "an admin takes over the webhook of somebody else",
      { id: MEMBER_ID, role: { isSystemRole: true } },
      true,
      "takeOver",
    ],
    ["a role that may only read asks an admin", undefined, false, "askAdmin"],
  ])("%s", (_name, user, can, nextStep) => {
    const store = makeStore(user, can);
    store.openWith({
      ...SAVED_WEBHOOK,
      enabled: false,
      pausedReason: "ownerInactive",
      recordOwnerUserId: can ? OTHER_MEMBER_ID : undefined,
    });

    expect(store.pausedNextStep).toBe(nextStep);
  });
});

const COMPANY_ID = "30000000-0000-4000-8000-000000000010";
const model = createCrmPreset(COMPANY_ID);

describe("WebhookModalStore event choices", () => {
  it("offers no event before the readable events are known", () => {
    const store = makeStore();
    store.openWith(NEW_WEBHOOK);
    expect(store.eventItems).toEqual([]);
  });

  it("offers only the events whose data the member may read", async () => {
    const store = makeStore();
    store.openWith(NEW_WEBHOOK);
    companyActions.getWebhookEventOptionsAction.mockResolvedValue({
      ok: true,
      data: ["record.created", "form.submitted"],
    });
    await store.loadEventOptions();
    expect(store.eventItems.map((item) => item.key)).toEqual(["record.created", "form.submitted"]);
  });

  it("keeps showing events a saved webhook already has so they can be removed", async () => {
    const store = makeStore();
    store.openWith(SAVED_WEBHOOK);
    companyActions.getWebhookEventOptionsAction.mockResolvedValue({ ok: true, data: ["record.created"] });
    await store.loadEventOptions();
    expect(store.eventItems.map((item) => item.key)).toEqual(["record.created", "messaging.message.received"]);
  });

  it("offers only the saved events when the readable events cannot be loaded", async () => {
    const store = makeStore();
    store.openWith(SAVED_WEBHOOK);
    companyActions.getWebhookEventOptionsAction.mockRejectedValue(new Error("offline"));
    await store.loadEventOptions();
    expect(store.eventItems.map((item) => item.key)).toEqual(["messaging.message.received"]);
  });

  it("says that the events could not be loaded, logs it, and loads them on the next try", async () => {
    const store = makeStore();
    const failure = new Error("offline");
    companyActions.getWebhookEventOptionsAction.mockRejectedValueOnce(failure);
    await store.loadEventOptions();
    expect(store.eventsLoadFailed).toBe(true);
    expect(captureApplicationError).toHaveBeenCalledExactlyOnceWith(failure);

    companyActions.getWebhookEventOptionsAction.mockResolvedValue({ ok: true, data: ["record.created"] });
    await store.loadEventOptions();
    expect(store.eventsLoadFailed).toBe(false);
    expect(store.eventItems.map((item) => item.key)).toEqual(["record.created"]);
  });

  it("logs why the lists and fields could not be loaded", async () => {
    const store = makeStore();
    const failure = new Error("offline");
    companyActions.getRecordModelAction.mockRejectedValueOnce(failure);
    await store.loadRecordModel();
    expect(store.modelLoadFailed).toBe(true);
    expect(captureApplicationError).toHaveBeenCalledExactlyOnceWith(failure);
  });
});

describe("WebhookModalStore record triggers", () => {
  it("loads the current schema without erasing a draft and submits the exact definition", async () => {
    const store = makeStore();
    const trigger = {
      query: { typeId: presetId(COMPANY_ID, "service"), filters: [], relationships: [], search: "Ready" },
      changedFieldIds: [presetId(COMPANY_ID, "service.amount")],
    };
    store.openWith({ ...SAVED_WEBHOOK, events: ["record.updated"], recordTrigger: trigger });
    store.onChange("description", "Unsaved text");
    companyActions.getRecordModelAction.mockResolvedValue({ ok: true, data: model });
    await store.loadRecordModel();
    await store.onSubmit();
    expect(submittedPayload()).toMatchObject({
      description: "Unsaved text",
      recordTrigger: trigger,
      expectedSchemaRevision: model.revision,
    });
  });

  it.each([
    [
      "leaves the record owner to the server when an admin takes a paused webhook over",
      "ownerInactive",
      true,
      null,
      undefined,
    ],
    ["sends the record owner an admin chose while taking over", "ownerInactive", true, MEMBER_ID, MEMBER_ID],
    ["keeps the record owner while the webhook stays paused", "ownerInactive", false, null, OTHER_MEMBER_ID],
    [
      "keeps the record owner after a pause that has nothing to do with the owner",
      "triggerFieldDeleted",
      true,
      null,
      OTHER_MEMBER_ID,
    ],
  ] as const)("%s", async (_name, pausedReason, enabled, chosen, expected) => {
    const store = makeStore({ id: MEMBER_ID, role: { isSystemRole: true } });
    companyActions.getRecordModelAction.mockResolvedValue({ ok: true, data: model });
    store.openWith({
      ...SAVED_WEBHOOK,
      events: ["record.created"],
      enabled: false,
      pausedReason,
      recordOwnerUserId: OTHER_MEMBER_ID,
    });
    await store.loadRecordModel();
    store.onChange("enabled", enabled);
    if (chosen) store.onChange("recordOwnerUserId", chosen);
    await store.onSubmit();

    expect(submittedPayload()).toMatchObject({ enabled });
    expect(submittedPayload().recordOwnerUserId).toBe(expected);
  });

  it("saves as soon as the lists are there when Save is pressed while they load", async () => {
    const store = makeStore();
    const lists = Promise.withResolvers<unknown>();
    companyActions.getRecordModelAction.mockReturnValueOnce(lists.promise);
    store.openWith({ ...SAVED_WEBHOOK, events: ["record.created"], recordTrigger: null });
    const loading = store.loadRecordModel();
    store.onChange("description", "Pressed early");
    const saving = store.onSubmit();
    expect(store.isLoading).toBe(true);
    expect(companyActions.upsertWebhookAction).not.toHaveBeenCalled();
    lists.resolve({ ok: true, data: model });
    await Promise.all([loading, saving]);
    expect(submittedPayload()).toMatchObject({
      description: "Pressed early",
      expectedSchemaRevision: model.revision,
    });
    expect(store.isOpen).toBe(false);
    expect(store.isLoading).toBe(false);
  });

  it("saves nothing when the dialog is closed before the lists are there", async () => {
    const store = makeStore();
    companyActions.getRecordModelAction.mockReturnValueOnce(Promise.withResolvers<unknown>().promise);
    store.openWith({ ...SAVED_WEBHOOK, events: ["record.created"], recordTrigger: null });
    void store.loadRecordModel();
    store.onChange("description", "Not wanted any more");
    const saving = store.onSubmit();
    store.close();
    store.cancelModelLoad();
    await saving;
    expect(companyActions.upsertWebhookAction).not.toHaveBeenCalled();
    expect(store.isLoading).toBe(false);
  });

  it("follows the first list when a record event is picked before the lists are there", async () => {
    const store = makeStore();
    const lists = Promise.withResolvers<unknown>();
    companyActions.getRecordModelAction.mockReturnValueOnce(lists.promise);
    store.add();
    const loading = store.loadRecordModel();
    store.onChange("url", "https://hooks.example.com/new");
    store.onChange("events", ["record.created"]);
    const saving = store.onSubmit();
    lists.resolve({ ok: true, data: model });
    await Promise.all([loading, saving]);
    expect(submittedPayload()).toMatchObject({
      recordTrigger: {
        query: { typeId: model.types.find((type) => !type.archived)?.id, filters: [], relationships: [] },
        changedFieldIds: [],
      },
    });
  });

  it("keeps all lists when they were chosen, and carries no pending choice into the next webhook", async () => {
    const store = makeStore();
    companyActions.getRecordModelAction.mockRejectedValueOnce(new Error("offline"));
    store.add();
    await store.loadRecordModel();
    store.onChange("events", ["record.created"]);
    store.close();
    store.cancelModelLoad();

    companyActions.getRecordModelAction.mockResolvedValue({ ok: true, data: model });
    store.openWith({ ...SAVED_WEBHOOK, events: ["record.created"], recordTrigger: null });
    await store.loadRecordModel();
    expect(store.form.recordTrigger).toBeNull();
    store.close();
    store.cancelModelLoad();

    store.add();
    await store.loadRecordModel();
    store.onChange("events", ["record.created"]);
    expect(store.form.recordTrigger).not.toBeNull();
    store.onChange("recordTrigger", null);
    await store.loadRecordModel();
    expect(store.form.recordTrigger).toBeNull();
  });

  it("loads the lists again when Save is pressed after they could not be loaded", async () => {
    const store = makeStore();
    store.openWith({ ...SAVED_WEBHOOK, events: ["record.updated"], recordTrigger: null });
    companyActions.getRecordModelAction.mockRejectedValueOnce(new Error("offline"));
    await store.loadRecordModel();
    expect(store.modelLoadFailed).toBe(true);
    companyActions.getRecordModelAction.mockResolvedValueOnce({ ok: true, data: model });
    await store.onSubmit();
    expect(submittedPayload()).toMatchObject({ id: SAVED_WEBHOOK.id, expectedSchemaRevision: model.revision });
    expect(store.isOpen).toBe(false);
  });

  it("retains a draft while the schema cannot be loaded, blocks submission and permits a retry", async () => {
    const store = makeStore();
    store.openWith({ ...SAVED_WEBHOOK, events: ["record.updated"], recordTrigger: null });
    store.onChange("description", "Keep this draft");
    companyActions.getRecordModelAction
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"));
    await store.loadRecordModel();
    await store.onSubmit();
    expect(companyActions.upsertWebhookAction).not.toHaveBeenCalled();
    expect(store.modelLoadFailed).toBe(true);
    expect(store.form.description).toBe("Keep this draft");
    companyActions.getRecordModelAction.mockResolvedValue({ ok: true, data: model });
    await store.loadRecordModel();
    await store.onSubmit();
    expect(submittedPayload()).toMatchObject({
      recordTrigger: null,
      description: "Keep this draft",
      expectedSchemaRevision: 1,
    });
  });

  it("ignores an obsolete model request and clears fields when switching sources", async () => {
    const store = makeStore();
    let resolveOld!: (value: { ok: true; data: typeof model }) => void;
    companyActions.getRecordModelAction.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    const old = store.loadRecordModel();
    store.cancelModelLoad();
    companyActions.getRecordModelAction.mockResolvedValue({ ok: true, data: { ...model, revision: 2 } });
    await store.loadRecordModel();
    resolveOld({ ok: true, data: model });
    await old;
    expect(store.recordModel?.revision).toBe(2);
    store.openWith({
      ...SAVED_WEBHOOK,
      events: ["record.updated"],
      recordTrigger: {
        query: { typeId: presetId(COMPANY_ID, "service"), filters: [], relationships: [], search: "Old" },
        changedFieldIds: [presetId(COMPANY_ID, "service.amount")],
      },
    });
    store.onChange("recordTrigger.query.typeId", presetId(COMPANY_ID, "task"));
    expect(store.form.recordTrigger).toEqual({
      query: { typeId: presetId(COMPANY_ID, "task"), filters: [], relationships: [] },
      changedFieldIds: [],
    });
    store.onChange("events", ["messaging.message.received"]);
    await store.onSubmit();
    expect(submittedPayload()).toMatchObject({ recordTrigger: null });
    expect(submittedPayload().recordOwnerUserId).toBeUndefined();
    expect(submittedPayload().expectedSchemaRevision).toBeUndefined();
  });
});
