import type { RootStore } from "@/core/stores/root.store";
import type { RecordModelView } from "@/features/records/record-model.schema";
import type { AutomationBuilderContext } from "../components/automation-builder.store";

import { isObservable } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { noAgentRuntimes } from "@/features/automation-rules/agent-runtime-availability";
import { AGENT_RUNTIMES } from "@/features/automation-rules/automation-rule.schema";
import { Action, Resource } from "@/generated/prisma";

const actions = vi.hoisted(() => ({
  deleteAutomationRuleAction: vi.fn(),
  previewAutomationRuleAction: vi.fn(),
  setAutomationRuleEnabledAction: vi.fn(),
  upsertAutomationRuleAction: vi.fn(),
}));

vi.mock("../actions", () => actions);

const sonner = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));

vi.mock("sonner", () => sonner);

import { toAutomationBuilderModel } from "../components/automation-builder-model";
import { blankAgentEffect } from "../components/automation-draft";
import { AutomationBuilderStore, AUTOMATION_PREVIEW_DELAY_MS } from "../components/automation-builder.store";

const DEALS = "11111111-1111-4111-8111-111111111111";
const TASKS = "11111111-1111-4111-8111-222222222222";
const NAME = "22222222-2222-4222-8222-111111111111";
const STAGE = "22222222-2222-4222-8222-222222222222";
const CLOSE = "22222222-2222-4222-8222-444444444444";
const TITLE = "22222222-2222-4222-8222-666666666666";
const RULE = "00000000-0000-4000-8000-0000000000a1";
const OTHER_RULE = "00000000-0000-4000-8000-0000000000a2";
const WEBHOOK = "66666666-6666-4666-8666-666666666666";
const OTHER_WEBHOOK = "66666666-6666-4666-8666-777777777777";
const RELATION = "55555555-5555-4555-8555-555555555555";

function field(id: string, typeId: string, valueType: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    typeId,
    label: `field ${id.slice(-3)}`,
    valueType,
    behavior: { kind: "input" },
    archived: false,
    required: false,
    options: [],
    position: 0,
    ...extra,
  };
}

const MODEL = toAutomationBuilderModel({
  revision: 1,
  types: [
    {
      id: DEALS,
      label: "Deal",
      pluralLabel: "Deals",
      archived: false,
      embedded: false,
      position: 0,
      primaryFieldId: NAME,
    },
    {
      id: TASKS,
      label: "Action",
      pluralLabel: "Actions",
      archived: false,
      embedded: false,
      position: 1,
      primaryFieldId: TITLE,
    },
  ],
  fields: [
    field(NAME, DEALS, "text"),
    field(STAGE, DEALS, "select", { options: [{ id: "won", label: "Won" }] }),
    field(CLOSE, DEALS, "date"),
    field(TITLE, TASKS, "text"),
  ],
  relationships: [
    {
      id: RELATION,
      sourceTypeId: TASKS,
      targetTypeId: DEALS,
      sourceLabel: "Deal",
      targetLabel: "Actions",
      archived: false,
    },
  ],
} as unknown as RecordModelView);

const CONTEXT: AutomationBuilderContext = {
  model: MODEL,
  runtimes: noAgentRuntimes(),
  webhooks: [],
  composer: true,
  cloud: true,
  timezone: "Europe/Berlin",
};

const SAVED = {
  id: RULE,
  ownerUserId: "u",
  owner: null,
  name: "Saved",
  enabled: true,
  trigger: { kind: "recordCreated", typeId: DEALS },
  conditions: [],
  effects: [],
  disabledReason: null,
  lastRunAt: null,
  lastRunStatus: null,
  createdAt: "2026-11-16T00:00:00.000Z",
  updatedAt: "2026-11-16T00:00:00.000Z",
};

function makeStore(viewer: { id?: string; admin?: boolean } = {}) {
  return new AutomationBuilderStore({
    userStore: {
      user: { id: viewer.id ?? "u", role: { isSystemRole: viewer.admin ?? false } },
      can: vi.fn(() => true),
    },
    localeStore: { getTranslation: (key: string) => key },
  } as unknown as RootStore);
}

function open(options: Parameters<AutomationBuilderStore["openForCreate"]>[2] = {}) {
  const store = makeStore();
  const onSaved = vi.fn();
  store.openForCreate(CONTEXT, onSaved, { typeId: DEALS, ...options });
  return { store, onSaved };
}

describe("AutomationBuilderStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    actions.previewAutomationRuleAction.mockResolvedValue({
      ok: true,
      data: { supported: true, total: 3, recordIds: [], alreadyFired: 0, truncated: false },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens a new automation as an empty chain on the list asked for, with nothing to discard", () => {
    const { store } = open();

    expect(store.isOpen).toBe(true);
    expect(store.form.effects).toEqual([]);
    expect(store.form.trigger.typeId).toBe(DEALS);
    expect(store.isExisting).toBe(false);
    expect(store.hasUnsavedChanges).toBe(false);
    expect(store.composedByMate).toBe(false);

    store.setName("Follow up");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  it("marks a draft handed over from the composer as drafted by Mate, and only a draft", () => {
    const draft = { name: "Composed", enabled: true, trigger: open().store.form.trigger, conditions: [], effects: [] };

    expect(open({ draft, composed: true }).store.composedByMate).toBe(true);
    expect(open({ draft }).store.composedByMate).toBe(false);
    expect(open({ composed: true }).store.composedByMate).toBe(false);
    expect(open({ draft, composed: true }).store.form.name).toBe("Composed");
  });

  it("opens a saved rule on the chain, on the tab asked for", () => {
    const store = makeStore();
    store.openForRule(CONTEXT, { ...SAVED, effects: [] } as never, vi.fn(), { pane: "runs" });

    expect(store.pane).toBe("runs");
    expect(store.isExisting).toBe(true);
    expect(store.form.id).toBe(RULE);
  });

  it("forgets the rule it showed before when a new automation is opened in the same session", () => {
    const store = makeStore();
    store.openForRule(CONTEXT, { ...SAVED, effects: [] } as never, vi.fn());
    expect(store.form.id).toBe(RULE);

    store.openForCreate(CONTEXT, vi.fn(), { typeId: DEALS });
    expect(store.isExisting).toBe(false);
    expect(store.form.id).toBeUndefined();
    expect(store.rule).toBeNull();

    store.openForRule(CONTEXT, { ...SAVED, effects: [] } as never, vi.fn());
    store.openForCreate(CONTEXT, vi.fn(), {
      draft: { name: "Reminder", enabled: true, trigger: store.form.trigger, conditions: [], effects: [] },
    });
    expect(store.isExisting).toBe(false);
    expect(store.form.id).toBeUndefined();
    expect(store.form.name).toBe("Reminder");
  });

  it("adds steps from the palette at the position asked for and opens the new card", () => {
    const { store } = open();

    store.openPalette({ index: 0 });
    expect(store.palette).toEqual({ index: 0 });
    store.addEffect("notify", 0);
    store.addEffect("agent", 1);

    expect(store.form.effects.map((effect) => effect.kind)).toEqual(["notify", "agent"]);
    expect(store.expanded).toBe("effect-1");
    expect(store.palette).toBeNull();

    store.addCondition(0);
    expect(store.form.conditions).toHaveLength(1);
    expect(store.expanded).toBe("condition-0");

    store.removeEffect(0);
    expect(store.form.effects.map((effect) => effect.kind)).toEqual(["agent"]);
  });

  it("refuses to save an incomplete chain, names what is missing and opens that card", async () => {
    const { store, onSaved } = open();
    store.setName("Needs a step");

    expect(await store.save()).toBe("incomplete");
    expect(store.isFlagged("effects")).toBe(true);
    expect(actions.upsertAutomationRuleAction).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();

    store.addEffect("agent", 0);
    expect(await store.save()).toBe("incomplete");
    expect(store.isFlagged("effects.0")).toBe(true);
    expect(store.expanded).toBe("effect-0");
  });

  it("lets the owner edit a rule and shows it read-only to everyone else", async () => {
    const owner = makeStore();
    owner.openForRule(CONTEXT, SAVED as never, vi.fn());
    expect(owner.isOwner).toBe(true);
    expect(owner.isReadOnly).toBe(false);
    expect(owner.canPauseAsAdmin).toBe(false);

    const member = makeStore({ id: "someone-else" });
    member.openForRule(CONTEXT, SAVED as never, vi.fn());
    member.setName("Renamed by a stranger");
    expect(member.isOwner).toBe(false);
    expect(member.isReadOnly).toBe(true);
    expect(member.canManage).toBe(false);
    expect(member.canPauseAsAdmin).toBe(false);
    expect(await member.save()).toBe("failed");
    expect(actions.upsertAutomationRuleAction).not.toHaveBeenCalled();

    const ownerless = makeStore({ admin: true });
    ownerless.openForRule(CONTEXT, { ...SAVED, ownerUserId: null } as never, vi.fn());
    expect(ownerless.isReadOnly).toBe(true);

    member.openForCreate(CONTEXT, vi.fn(), { typeId: DEALS });
    expect(member.isReadOnly).toBe(false);
  });

  it("knows which way of running an agent the member can set up, not only look at", () => {
    const granted = new Set<string>([
      `${Resource.routines}:${Action.create}`,
      `${Resource.company}:${Action.readOwn}`,
      `${Resource.company}:${Action.readAll}`,
    ]);
    const store = new AutomationBuilderStore({
      userStore: {
        user: { id: "u", role: { isSystemRole: false } },
        can: (resource: string, action: string) => granted.has(`${resource}:${action}`),
      },
      localeStore: { getTranslation: (key: string) => key },
    } as unknown as RootStore);

    const settable = () => AGENT_RUNTIMES.filter(store.canSetUpRuntime);
    expect(settable()).toEqual(["runner"]);
    granted.add(`${Resource.company}:${Action.update}`);
    expect(settable()).toEqual(["mate", "ownKey", "runner"]);
  });

  it("lets an admin pause someone else's rule through the enable action, and only pause it", async () => {
    const paused = { ...SAVED, enabled: false, disabledReason: "disabledByUser" };
    actions.setAutomationRuleEnabledAction.mockResolvedValue({ ok: true, data: paused });
    const onSaved = vi.fn();
    const admin = makeStore({ id: "admin", admin: true });
    admin.openForRule(CONTEXT, SAVED as never, onSaved);

    expect(admin.isReadOnly).toBe(true);
    expect(admin.canPauseAsAdmin).toBe(true);
    expect(await admin.pauseAsAdmin()).toBe(true);

    expect(actions.setAutomationRuleEnabledAction).toHaveBeenCalledWith({ id: RULE, enabled: false });
    expect(actions.upsertAutomationRuleAction).not.toHaveBeenCalled();
    expect(admin.form.enabled).toBe(false);
    expect(admin.rule).toEqual(paused);
    expect(admin.hasUnsavedChanges).toBe(false);
    expect(admin.isOpen).toBe(true);
    expect(onSaved).toHaveBeenCalledWith(paused);
    expect(admin.canPauseAsAdmin).toBe(false);
    expect(await admin.pauseAsAdmin()).toBe(false);
    expect(actions.setAutomationRuleEnabledAction).toHaveBeenCalledTimes(1);
  });

  it("keeps the rule running and says why when the pause is refused", async () => {
    actions.setAutomationRuleEnabledAction.mockResolvedValue({ ok: false, error: { errors: [], properties: {} } });
    const admin = makeStore({ id: "admin", admin: true });
    admin.openForRule(CONTEXT, SAVED as never, vi.fn());

    expect(await admin.pauseAsAdmin()).toBe(false);
    expect(admin.form.enabled).toBe(true);
    expect(admin.isLoading).toBe(false);
  });

  it("keeps a red mark on the card it was given to when cards are removed or added", async () => {
    const { store } = open();
    store.setName("Flags");
    store.addEffect("notify", 0);
    store.addEffect("agent", 0);
    store.addCondition(0);
    store.addCondition(1);
    store.patchCondition(0, { operator: "notEmpty" });

    expect(await store.save()).toBe("incomplete");
    expect(store.invalid).toEqual(["conditions.1", "effects.0"]);

    store.removeEffect(0);
    expect(store.isFlagged("effects.0")).toBe(false);
    expect(store.form.effects.map((effect) => effect.kind)).toEqual(["notify"]);

    store.removeCondition(0);
    expect(store.invalid).toEqual(["conditions.0"]);

    store.addCondition(0);
    expect(store.invalid).toEqual(["conditions.1"]);
    store.removeCondition(1);
    expect(store.invalid).toEqual([]);
  });

  it("moves a red mark along with its step when another step is put in front of it", async () => {
    const { store } = open();
    store.setName("Flags");

    expect(await store.save()).toBe("incomplete");
    expect(store.isFlagged("effects")).toBe(true);

    store.addEffect("agent", 0);
    expect(store.isFlagged("effects")).toBe(false);
    expect(await store.save()).toBe("incomplete");
    expect(store.invalid).toEqual(["effects.0"]);

    store.addEffect("notify", 0);
    expect(store.invalid).toEqual(["effects.1"]);
    expect(store.isFlagged("effects.0")).toBe(false);
  });

  it("saves a complete chain, hands the rule back and closes", async () => {
    actions.upsertAutomationRuleAction.mockResolvedValue({ ok: true, data: SAVED });
    const { store, onSaved } = open();
    store.patchTrigger({ kind: "recordCreated" });
    store.setName("Ask on creation");
    store.addEffect("agent", 0);
    store.setEffect(0, { ...blankAgentEffect("mate"), prompt: "Draft a reply to {{record.name}}" });

    expect(await store.save()).toBe("saved");

    expect(actions.upsertAutomationRuleAction).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Ask on creation",
        enabled: true,
        trigger: expect.objectContaining({ kind: "recordCreated", typeId: DEALS }),
        effects: [{ kind: "agent", runtime: "mate", prompt: "Draft a reply to {{record.name}}" }],
      }),
    );
    expect(onSaved).toHaveBeenCalledWith(SAVED);
    expect(store.isOpen).toBe(false);
  });

  it("stays open and reports the failure when the server refuses the rule", async () => {
    actions.upsertAutomationRuleAction.mockResolvedValue({ ok: false, error: { errors: [], properties: {} } });
    const { store, onSaved } = open();
    store.setName("Refused");
    store.addEffect("notify", 0);

    expect(await store.save()).toBe("failed");
    expect(store.isOpen).toBe(true);
    expect(onSaved).not.toHaveBeenCalled();
    expect(store.isLoading).toBe(false);
  });

  it("does not apply a save answer to another rule that was opened while it was on its way", async () => {
    let release: (result: unknown) => void = () => undefined;
    actions.upsertAutomationRuleAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const { store, onSaved } = open();
    store.setName("Slow save");
    store.addEffect("notify", 0);
    const saving = store.save();

    const other = { ...SAVED, id: OTHER_RULE, name: "Other" };
    const onOtherSaved = vi.fn();
    store.close();
    store.openForRule(CONTEXT, other as never, onOtherSaved);
    release({ ok: true, data: SAVED });

    expect(await saving).toBe("saved");
    expect(store.isOpen).toBe(true);
    expect(store.form).toMatchObject({ id: OTHER_RULE, name: "Other" });
    expect(store.rule).toEqual(other);
    expect(onSaved).toHaveBeenCalledWith(SAVED);
    expect(onOtherSaved).not.toHaveBeenCalled();
  });

  it("does not put the failure of a late save on another rule's form", async () => {
    let release: (result: unknown) => void = () => undefined;
    actions.upsertAutomationRuleAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const { store } = open();
    store.setName("Slow save");
    store.addEffect("notify", 0);
    const saving = store.save();

    store.close();
    store.openForRule(CONTEXT, { ...SAVED, id: OTHER_RULE } as never, vi.fn());
    release({ ok: false, error: { errors: ["refused"], properties: {} } });

    expect(await saving).toBe("failed");
    expect(store.error).toBeUndefined();
    expect(store.isOpen).toBe(true);
    expect(store.form.id).toBe(OTHER_RULE);
  });

  it("does not apply the answer of an admin pause to another rule that was opened meanwhile", async () => {
    let release: (result: unknown) => void = () => undefined;
    actions.setAutomationRuleEnabledAction.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const onSaved = vi.fn();
    const admin = makeStore({ id: "admin", admin: true });
    admin.openForRule(CONTEXT, SAVED as never, onSaved);
    const pausing = admin.pauseAsAdmin();

    const other = { ...SAVED, id: OTHER_RULE, name: "Other" };
    const onOtherSaved = vi.fn();
    admin.close();
    admin.openForRule(CONTEXT, other as never, onOtherSaved);
    const paused = { ...SAVED, enabled: false, disabledReason: "disabledByUser" };
    release({ ok: true, data: paused });

    expect(await pausing).toBe(true);
    expect(admin.rule).toEqual(other);
    expect(admin.form).toMatchObject({ id: OTHER_RULE, enabled: true });
    expect(onSaved).toHaveBeenCalledWith(paused);
    expect(onOtherSaved).not.toHaveBeenCalled();
  });

  it("refuses to save a step whose webhook is gone, opens that card and leaves the rule untouched", async () => {
    const rule = { ...SAVED, effects: [{ kind: "callWebhook", webhookId: WEBHOOK }] };
    const store = makeStore();
    const other = { id: OTHER_WEBHOOK, label: "Other", subscribed: true };
    store.openForRule({ ...CONTEXT, webhooks: [other] }, rule as never, vi.fn());

    expect(store.unavailable).toEqual([{ card: "effects.0", what: "webhook" }]);
    expect(store.unavailableAt("effects.0")).toBe("webhook");
    expect(await store.save()).toBe("unavailable");
    expect(store.isFlagged("effects.0")).toBe(true);
    expect(store.expanded).toBe("effect-0");
    expect(actions.upsertAutomationRuleAction).not.toHaveBeenCalled();

    store.setEffect(0, { kind: "callWebhook", webhookId: OTHER_WEBHOOK });
    expect(store.unavailable).toEqual([]);
  });

  it("refuses to save a step whose webhook has not selected the automation event", async () => {
    const rule = { ...SAVED, effects: [{ kind: "callWebhook", webhookId: WEBHOOK }] };
    const store = makeStore();
    const silent = { id: WEBHOOK, label: "Silent", subscribed: false };
    store.openForRule({ ...CONTEXT, webhooks: [silent] }, rule as never, vi.fn());

    expect(store.unavailableAt("effects.0")).toBe("webhookEvent");
    expect(await store.save()).toBe("unavailable");
    expect(store.expanded).toBe("effect-0");
    expect(actions.upsertAutomationRuleAction).not.toHaveBeenCalled();
  });

  it("marks a pinned runner as gone for the owner only, not for an admin who looks at a colleague's rule", () => {
    const rule = {
      ...SAVED,
      effects: [
        { kind: "agent", runtime: "runner", prompt: "Check", runnerId: "88888888-8888-4888-8888-888888888888" },
      ],
    };
    const noRunner = { available: false, reason: "noRunner" as const, models: [], runners: [] };
    const context = { ...CONTEXT, runtimes: { ...noAgentRuntimes(), runner: noRunner } };

    const owner = makeStore();
    owner.openForRule(context, rule as never, vi.fn());
    expect(owner.unavailable).toEqual([{ card: "effects.0", what: "runner" }]);

    const admin = makeStore({ id: "admin", admin: true });
    admin.openForRule(context, rule as never, vi.fn());
    expect(admin.isOwner).toBe(false);
    expect(admin.unavailable).toEqual([]);
  });

  it("asks for a model before saving an own-key step when the workspace has several keys", async () => {
    actions.upsertAutomationRuleAction.mockResolvedValue({ ok: true, data: SAVED });
    const models = [
      { id: "m-1", label: "One" },
      { id: "m-2", label: "Two" },
    ];
    const several = { available: true, reason: null, models, runners: [], defaultModel: null };
    const rule = { ...SAVED, effects: [{ kind: "agent", runtime: "ownKey", prompt: "Summarise it" }] };
    const store = makeStore();
    store.openForRule({ ...CONTEXT, runtimes: { ...noAgentRuntimes(), ownKey: several } }, rule as never, vi.fn());

    expect(await store.save()).toBe("incomplete");
    expect(store.isFlagged("effects.0")).toBe(true);
    expect(store.expanded).toBe("effect-0");
    expect(actions.upsertAutomationRuleAction).not.toHaveBeenCalled();

    store.setEffect(0, { kind: "agent", runtime: "ownKey", prompt: "Summarise it", model: "m-2", runnerId: "" });
    expect(await store.save()).toBe("saved");

    const single = makeStore();
    const oneKey = { ...several, models: models.slice(0, 1), defaultModel: "m-1" };
    single.openForRule({ ...CONTEXT, runtimes: { ...noAgentRuntimes(), ownKey: oneKey } }, rule as never, vi.fn());
    expect(await single.save()).toBe("saved");
  });

  it("keeps a webhook step as it is for a member who may not see webhooks", async () => {
    actions.upsertAutomationRuleAction.mockResolvedValue({ ok: true, data: SAVED });
    const rule = { ...SAVED, effects: [{ kind: "callWebhook", webhookId: WEBHOOK }] };
    const store = makeStore();
    store.openForRule({ ...CONTEXT, webhooks: null }, rule as never, vi.fn());
    store.setName("Renamed");

    expect(store.unavailable).toEqual([]);
    expect(await store.save()).toBe("saved");
    expect(actions.upsertAutomationRuleAction).toHaveBeenCalledWith(
      expect.objectContaining({ effects: [{ kind: "callWebhook", webhookId: WEBHOOK }] }),
    );
  });

  it("starts a new condition with a comparison its field can be saved with", () => {
    const { store } = open();

    store.addCondition(0);

    expect(store.form.conditions).toEqual([{ fieldId: NAME, operator: "equals", value: "", values: [], kept: null }]);
  });

  it("drops the link of a create step when the trigger moves to a list or an event the link does not fit", () => {
    const { store } = open();
    store.addEffect("createRecord", 0);
    const linked = () => {
      const step = store.form.effects[0];
      if (step?.kind !== "createRecord") throw new Error("expected a create step");
      store.setEffect(0, { ...step, typeId: TASKS, titleFieldId: TITLE, relationId: RELATION });
    };
    const link = () => {
      const step = store.form.effects[0];
      return step?.kind === "createRecord" ? step.relationId : undefined;
    };

    linked();
    store.patchTrigger({ fieldIds: [NAME] });
    expect(link()).toBe(RELATION);

    store.patchTrigger({ typeId: TASKS, fieldId: "", fieldIds: [], value: "" });
    expect(link()).toBe("");

    store.patchTrigger({ typeId: DEALS });
    linked();
    store.patchTrigger({ kind: "messageReceived", fieldId: "", fieldIds: [], value: "" });
    expect(link()).toBe("");
  });

  it("previews a date reminder once the trigger is complete, after a short delay", async () => {
    const { store } = open();
    store.patchTrigger({ kind: "dateReached", fieldId: "" });
    await vi.advanceTimersByTimeAsync(AUTOMATION_PREVIEW_DELAY_MS);
    expect(actions.previewAutomationRuleAction).not.toHaveBeenCalled();
    expect(store.preview).toBeNull();

    store.patchTrigger({ kind: "dateReached", fieldId: CLOSE, days: "2", direction: "before" });
    expect(actions.previewAutomationRuleAction).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTOMATION_PREVIEW_DELAY_MS);

    expect(actions.previewAutomationRuleAction).toHaveBeenCalledWith({
      rule: {
        trigger: expect.objectContaining({ kind: "dateReached", typeId: DEALS, fieldId: CLOSE, days: 2 }),
        conditions: [],
      },
    });
    expect(store.preview).toEqual({ supported: true, total: 3, recordIds: [], alreadyFired: 0, truncated: false });
  });

  it("keeps the last answer for the latest edit when previews overlap", async () => {
    const { store } = open();
    let release: (value: unknown) => void = () => undefined;
    actions.previewAutomationRuleAction
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
      .mockResolvedValueOnce({
        ok: true,
        data: { supported: true, total: 9, recordIds: [], alreadyFired: 0, truncated: false },
      });

    store.patchTrigger({ kind: "dateReached", fieldId: CLOSE, days: "1" });
    await vi.advanceTimersByTimeAsync(AUTOMATION_PREVIEW_DELAY_MS);
    store.patchTrigger({ days: "3" });
    await vi.advanceTimersByTimeAsync(AUTOMATION_PREVIEW_DELAY_MS);
    release({ ok: true, data: { supported: true, total: 1, recordIds: [], alreadyFired: 0, truncated: false } });
    await vi.advanceTimersByTimeAsync(0);

    expect(store.preview?.total).toBe(9);
  });

  describe("switching a saved automation to a schedule", () => {
    const MATE_ONLY = { ...SAVED, effects: [{ kind: "agent", prompt: "Summarise the deal", runtime: "mate" }] };

    function openSaved() {
      const refresh = vi.fn(() => Promise.resolve());
      const store = new AutomationBuilderStore({
        userStore: { user: { id: "u", role: { isSystemRole: false } }, can: vi.fn(() => true) },
        localeStore: { getTranslation: (key: string) => key },
        automationsStore: { refresh },
      } as unknown as RootStore);
      const handoff = vi.fn();
      store.setScheduleHandoff(handoff);
      store.openForRule(CONTEXT, MATE_ONLY as never, vi.fn());
      return { store, handoff, refresh };
    }

    it("offers the schedule for a saved automation the viewer may delete", () => {
      const { store } = openSaved();

      expect(store.offersSchedule).toBe(true);
    });

    it("hands the draft over with a replacement that deletes the saved rule only when asked", async () => {
      const { store, handoff, refresh } = openSaved();
      actions.deleteAutomationRuleAction.mockResolvedValue({ ok: true, data: null });

      store.switchToSchedule();

      expect(store.isOpen).toBe(false);
      expect(actions.deleteAutomationRuleAction).not.toHaveBeenCalled();
      const [draft, replacement] = handoff.mock.calls[0];
      expect(draft.name).toBe("Saved");

      await replacement.replace();

      expect(actions.deleteAutomationRuleAction).toHaveBeenCalledWith({ id: RULE });
      expect(refresh).toHaveBeenCalled();
    });

    it("reopens the saved rule with the unsaved edits when the switch is taken back", () => {
      const { store, handoff } = openSaved();
      store.setName("Renamed");

      store.switchToSchedule();
      handoff.mock.calls[0][1].reopen();

      expect(store.isOpen).toBe(true);
      expect(store.form.id).toBe(RULE);
      expect(store.form.name).toBe("Renamed");
    });

    it("keeps a flow with a runner step as the same rule on a schedule, without a routine", () => {
      const runner = "88888888-8888-4888-8888-888888888888";
      const onRunner = { kind: "agent", prompt: "Review the open deals", runtime: "runner", runnerId: runner };
      const { store, handoff } = openSaved();
      store.openForRule(CONTEXT, { ...SAVED, effects: [onRunner] } as never, vi.fn());

      store.setStart("schedule");

      expect(handoff).not.toHaveBeenCalled();
      expect(store.isOpen).toBe(true);
      expect(store.startsOnSchedule).toBe(true);
      expect(store.form.id).toBe(RULE);
      expect(store.form.trigger).toMatchObject({ kind: "schedule", cronExpression: "0 9 * * *" });
      expect(store.form.effects).toEqual([
        expect.objectContaining({ kind: "agent", runtime: "runner", runnerId: runner }),
      ]);

      store.setStart("event");
      expect(store.form.trigger).toMatchObject({ kind: "recordCreated", typeId: DEALS });
      expect(store.form.id).toBe(RULE);
    });

    it("hands a Mate-only flow to a routine, but never a rule that is already scheduled", () => {
      const { store, handoff } = openSaved();
      store.setStart("schedule");
      expect(handoff).toHaveBeenCalledTimes(1);

      const scheduled = { kind: "schedule", cronExpression: "0 9 * * 1", timezone: "Europe/Berlin" };
      store.openForRule(CONTEXT, { ...MATE_ONLY, trigger: scheduled } as never, vi.fn());
      store.setStart("event");
      store.setStart("schedule");

      expect(handoff).toHaveBeenCalledTimes(1);
      expect(store.isOpen).toBe(true);
      expect(store.form.trigger.kind).toBe("schedule");
    });

    it("resets a saved automation to its saved state", () => {
      const { store } = openSaved();
      store.setName("Renamed");

      store.resetChanges();

      expect(store.form.name).toBe("Saved");
      expect(store.hasUnsavedChanges).toBe(false);
    });
  });

  describe("a rule whose trigger the builder keeps as it is", () => {
    const FORM = "77777777-7777-4777-8777-777777777777";
    const FORM_RULE = {
      ...SAVED,
      trigger: { kind: "formSubmitted", typeId: DEALS, sourceId: FORM, timezone: "Europe/Berlin" },
      effects: [{ kind: "agent", prompt: "Welcome the lead", runtime: "mate" }],
    };

    function hasObservable(value: unknown): boolean {
      if (isObservable(value)) return true;
      if (Array.isArray(value)) return value.some(hasObservable);
      if (value && typeof value === "object") return Object.values(value).some(hasObservable);
      return false;
    }

    it("sends the preview a plain copy, which a server action can take", async () => {
      const store = makeStore();
      store.openForRule(CONTEXT, FORM_RULE as never, vi.fn());

      store.resetChanges();
      await vi.advanceTimersByTimeAsync(AUTOMATION_PREVIEW_DELAY_MS);

      expect(actions.previewAutomationRuleAction).toHaveBeenCalled();
      const calls = actions.previewAutomationRuleAction.mock.calls;
      const [payload] = calls[calls.length - 1];
      expect(payload.rule.trigger).toEqual(FORM_RULE.trigger);
      expect(hasObservable(payload)).toBe(false);
    });

    it("saves a plain copy, which a server action can take", async () => {
      actions.upsertAutomationRuleAction.mockResolvedValue({ ok: true, data: FORM_RULE });
      const store = makeStore();
      store.openForRule(CONTEXT, FORM_RULE as never, vi.fn());
      store.setName("Renamed");

      expect(await store.save()).toBe("saved");

      const [payload] = actions.upsertAutomationRuleAction.mock.calls[0];
      expect(payload.trigger).toEqual(FORM_RULE.trigger);
      expect(hasObservable(payload)).toBe(false);
    });
  });
});
