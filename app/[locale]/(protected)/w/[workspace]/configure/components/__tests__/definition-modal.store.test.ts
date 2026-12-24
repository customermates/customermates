import { omit } from "lodash";
import { describe, expect, it, vi } from "vitest";
import type { RootStore } from "@/core/stores/root.store";
import { createCrmPreset, presetId } from "@/features/records/crm-preset";
import { recordInvariant } from "@/features/records/record-invariant";
import { ConfigurationChangeSchema } from "@/features/records/configuration.schema";
vi.mock("../../../records/actions", () => ({
  applyRecordConfigurationAction: vi.fn(),
  previewRecordConfigurationAction: vi.fn(),
}));
import { AttributeColumnStore } from "../attribute-column.store";
import { FieldModalStore } from "../field-modal.store";
import { applyRecordConfigurationAction, previewRecordConfigurationAction } from "../../../records/actions";
import { TypeModalStore } from "../type-modal.store";
import { RelationshipModalStore } from "../relationship-modal.store";
vi.mock("@/core/utils/toast-zod-error-tree", () => ({ toastZodErrorTree: vi.fn() }));
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
const company = "6487f9fb-7b10-439a-b783-9d3da8184b14";
const id = (key: string) => presetId(company, key);
const root = {
  registerModalStore: vi.fn(),
  localeStore: { locale: "en", getTranslation: (key: string) => key },
} as unknown as RootStore;

function validate(operations: unknown) {
  return ConfigurationChangeSchema.parse({ expectedRevision: 1, idempotencyKey: crypto.randomUUID(), operations });
}

describe("configuration modal contracts", () => {
  it("explains the picture field and offers provider photos only while an editable image field is assigned", () => {
    const model = createCrmPreset(company);
    const field = recordInvariant(model.fields.find((field) => field.id === id("contact.avatarUrl")));
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("contact"), field);
    expect(store.pictureListLabel).toBe("Contacts");
    expect(store.providerAvatarAvailable).toBe(true);
    model.capabilities[0].fields = [];
    store.edit(model, id("contact"), field);
    expect(store.pictureListLabel).toBeUndefined();
    expect(store.providerAvatarAvailable).toBe(false);
  });
  it("sends edited definitions without a lifecycle flag and keeps their ids", () => {
    const model = createCrmPreset(company);
    const type = recordInvariant(model.types.find((type) => type.id === id("organization")));
    const field = recordInvariant(
      model.fields.find((field) => field.typeId === type.id && field.id !== type.primaryFieldId),
    );
    const typeStore = new TypeModalStore(root, model, vi.fn());
    typeStore.edit(model, type);
    typeStore.onChange("name", "Company");
    const typeOperation = validate(typeStore.operations()).operations[0];
    expect(typeOperation.operation === "putType" && typeOperation.type).toMatchObject({
      id: type.id,
      label: "Company",
    });
    expect(typeOperation.operation === "putType" && "archived" in typeOperation.type).toBe(false);
    const fieldStore = new FieldModalStore(root, model, vi.fn());
    fieldStore.edit(model, type.id, field);
    fieldStore.onChange("label", "Renamed");
    const fieldOperation = validate(fieldStore.operations()).operations[0];
    expect(fieldOperation.operation === "putField" && fieldOperation.field).toMatchObject({
      id: field.id,
      label: "Renamed",
      behavior: field.behavior,
    });
    expect(fieldOperation.operation === "putField" && "archived" in fieldOperation.field).toBe(false);
    const relation = recordInvariant(model.relationships[0]);
    const relationStore = new RelationshipModalStore(root, model, vi.fn());
    relationStore.edit(model, relation.sourceTypeId, relation);
    const relationOperation = validate(relationStore.operations()).operations[0];
    const relationDefinition = omit(relation, "archived");
    expect(relationOperation.operation === "putRelationship" && relationOperation.relationship).toEqual(
      relationDefinition,
    );
  });
  it("preserves and edits generic option metadata while retaining explicit zero probability", () => {
    const model = createCrmPreset(company);
    const field = recordInvariant(model.fields.find((field) => field.id === id("deal.stage")));
    const option = recordInvariant(field.options[0]);
    option.attributes = [
      { key: "probability", value: { kind: "decimal", value: "0", currency: null } },
      { key: "priority", value: { kind: "decimal", value: "2.25", currency: null } },
      { key: "active", value: { kind: "boolean", value: false } },
    ];
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("deal"), field);
    const [probability, priority] = store.form.choices.columns;
    expect(store.form.choices.options[0].cells[probability.id]).toBe("0");
    store.onChange(`choices.options.0.cells.${priority.id}`, "3.50");
    const operation = validate(store.operations()).operations[0];
    expect(operation.operation).toBe("putField");
    if (operation.operation !== "putField") throw new Error("Expected field operation");
    expect(operation.field.options[0].attributes).toEqual([
      { key: "probability", value: { kind: "decimal", value: "0", currency: null } },
      { key: "priority", value: { kind: "decimal", value: "3.50", currency: null } },
      { key: "active", value: { kind: "boolean", value: false } },
    ]);
  });
  it("round trips a deeply composed seeded calculation unchanged", () => {
    const model = createCrmPreset(company);
    const field = recordInvariant(model.fields.find((field) => field.id === id("deal.weightedValue")));
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("deal"), field);
    const operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putField" && operation.field.behavior).toEqual(field.behavior);
  });
  it("keeps the message switches of an edited relationship", () => {
    const model = createCrmPreset(company);
    const relation = recordInvariant(
      model.relationships.find((relation) => relation.id === id("contact.organizations")),
    );
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, relation.sourceTypeId, relation);
    store.onChange("targetLabel", "People");
    const operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putRelationship" && operation.relationship).toEqual({
      ...omit(relation, "archived"),
      targetLabel: "People",
      messagesOnSource: false,
      messagesOnTarget: true,
    });
  });
  it("creates relationships without message switches", () => {
    const model = createCrmPreset(company);
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"), undefined, id("service"));
    store.onChange("sourceLabel", "Offered services");
    store.onChange("targetLabel", "Offered in deals");
    const operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putRelationship" && operation.relationship).toMatchObject({
      messagesOnSource: false,
      messagesOnTarget: false,
    });
  });
});

describe("field value defaults and typed snapshot triggers", () => {
  it("distinguishes an absent Boolean default from an explicitly false default", () => {
    const model = createCrmPreset(company);
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("organization"), null);
    store.onChange("label", "Confirmed");
    store.onChange("valueType", "boolean");
    let operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putField" && operation.field.behavior).toEqual({ kind: "input" });
    store.onChange("hasDefaultValue", true);
    operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putField" && operation.field.behavior).toEqual({
      kind: "input",
      defaultValue: { kind: "boolean", value: false },
    });
    store.onChange("hasDefaultValue", false);
    operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putField" && operation.field.behavior).toEqual({ kind: "input" });
  });
  it("preserves zero and exact decimal defaults, then clears incompatible local defaults when type changes", () => {
    const model = createCrmPreset(company);
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("organization"), null);
    store.onChange("label", "Budget");
    store.onChange("valueType", "currency");
    store.onChange("hasDefaultValue", true);
    store.onChange("defaultValue", "0");
    let operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putField" && operation.field.behavior).toEqual({
      kind: "input",
      defaultValue: { kind: "decimal", value: "0", currency: "EUR" },
    });
    store.onChange("defaultValue", "1234567890.123456789");
    operation = validate(store.operations()).operations[0];
    expect(operation.operation === "putField" && operation.field.behavior).toEqual({
      kind: "input",
      defaultValue: { kind: "decimal", value: "1234567890.123456789", currency: "EUR" },
    });
    store.onChange("valueType", "boolean");
    expect(store.form.hasDefaultValue).toBe(false);
    expect(store.form.defaultValue).toBeUndefined();
  });
  it("round trips Boolean, date-range and rich-text snapshot trigger values without string coercion", () => {
    const model = createCrmPreset(company);
    const base = recordInvariant(model.fields.find((field) => field.id === id("deal.name")));
    const cases = [
      { type: "boolean" as const, value: { kind: "boolean" as const, value: false } },
      { type: "dateRange" as const, value: { kind: "range" as const, start: "2026-10-03", end: "2026-10-06" } },
      { type: "richText" as const, value: { kind: "richText" as const, documentJson: JSON.stringify({ blocks: [] }) } },
    ];
    for (const item of cases) {
      const trigger = { ...base, valueType: item.type, behavior: { kind: "input" as const } };
      const field = {
        ...recordInvariant(model.fields.find((field) => field.id === id("deal.totalValue"))),
        behavior: {
          kind: "snapshot" as const,
          expression: { kind: "literal" as const, value: { kind: "decimal" as const, value: "7", currency: "EUR" } },
          capture: "whenChanged" as const,
          triggerFieldId: trigger.id,
          triggerValue: item.value,
        },
      };
      const configured = { ...model, fields: model.fields.map((field) => (field.id === trigger.id ? trigger : field)) };
      configured.fields = configured.fields.filter((definition) => definition.id !== field.id).concat(field);
      const store = new FieldModalStore(root, configured, vi.fn());
      store.edit(configured, id("deal"), field);
      const operation = validate(store.operations()).operations[0];
      expect(operation.operation === "putField" && operation.field.behavior).toEqual(field.behavior);
    }
  });
});

describe("field summary publication previews", () => {
  function setup(admin: boolean) {
    const model = createCrmPreset(company);
    const completed = vi.fn().mockResolvedValue(undefined);
    const configuredRoot = {
      ...root,
      recordWorkspaceStore: { refreshNavigation: vi.fn().mockResolvedValue(undefined) },
    } as unknown as RootStore;
    const store = new FieldModalStore(configuredRoot, model, completed, admin);
    const field = recordInvariant(model.fields.find((field) => field.id === id("deal.weightedValue")));
    store.edit(model, id("deal"), field);
    return { store, field };
  }
  function preview(fieldId: string, hash: string, valid = true) {
    return {
      ok: true as const,
      data: {
        expectedRevision: 1,
        nextRevision: 2,
        valid,
        execution: "synchronous" as const,
        dataValidation: "complete" as const,
        affectedRecords: 0,
        hiddenRecords: false,
        references: [],
        issues: [],
        calculations: [{ fieldId, dependencyHash: hash }],
      },
    };
  }
  it("previews the server-approved dependency bundle before applying and keeps the same hash and idempotency key", async () => {
    vi.mocked(previewRecordConfigurationAction).mockReset();
    vi.mocked(applyRecordConfigurationAction).mockReset();
    const { store, field } = setup(true);
    const hash = "a".repeat(64);
    store.onChange("publishedSummary", true);
    vi.mocked(previewRecordConfigurationAction)
      .mockResolvedValueOnce(preview(field.id, hash))
      .mockResolvedValueOnce(preview(field.id, hash));
    await store.onSubmit();
    expect(previewRecordConfigurationAction).toHaveBeenCalledTimes(2);
    expect(applyRecordConfigurationAction).not.toHaveBeenCalled();
    const approved = vi.mocked(previewRecordConfigurationAction).mock.calls[1][0];
    expect(approved.operations).toContainEqual({
      operation: "publishSummary",
      fieldId: field.id,
      published: true,
      dependencyHash: hash,
    });
    vi.mocked(applyRecordConfigurationAction).mockResolvedValueOnce({
      ok: true,
      data: { status: "completed", refs: [], schemaRevision: 2 },
    });
    await store.onSubmit();
    expect(applyRecordConfigurationAction).toHaveBeenCalledExactlyOnceWith(approved);
  });
  it("does not emit publication authority from an ordinary schema manager's local draft", async () => {
    vi.mocked(previewRecordConfigurationAction).mockReset();
    vi.mocked(applyRecordConfigurationAction).mockReset();
    const { store, field } = setup(false);
    store.onChange("publishedSummary", true);
    vi.mocked(previewRecordConfigurationAction).mockResolvedValueOnce(preview(field.id, "a".repeat(64)));
    await store.onSubmit();
    expect(previewRecordConfigurationAction).toHaveBeenCalledOnce();
    expect(
      vi
        .mocked(previewRecordConfigurationAction)
        .mock.calls[0][0].operations.some((operation) => operation.operation === "publishSummary"),
    ).toBe(false);
  });
  it("retries a failed approval preview without adding duplicate publication operations", async () => {
    vi.mocked(previewRecordConfigurationAction).mockReset();
    vi.mocked(applyRecordConfigurationAction).mockReset();
    const { store, field } = setup(true);
    const hash = "c".repeat(64);
    store.onChange("publishedSummary", true);
    vi.mocked(previewRecordConfigurationAction)
      .mockResolvedValueOnce(preview(field.id, hash))
      .mockResolvedValueOnce({
        ok: false,
        error: { errors: ["Unavailable"] },
        failure: { kind: "unavailable", issues: [{ code: "custom", path: [], message: "Unavailable" }] },
      });
    await store.onSubmit();
    expect(store.preview).toBeNull();
    vi.mocked(previewRecordConfigurationAction).mockResolvedValueOnce(preview(field.id, hash));
    await store.onSubmit();
    expect(previewRecordConfigurationAction).toHaveBeenCalledTimes(3);
    expect(store.operations().filter((operation) => operation.operation === "publishSummary")).toEqual([
      { operation: "publishSummary", fieldId: field.id, published: true, dependencyHash: hash },
    ]);
    expect(applyRecordConfigurationAction).not.toHaveBeenCalled();
  });
  it("renews a published field against the changed dependency hash and drops approval after another edit", async () => {
    vi.mocked(previewRecordConfigurationAction).mockReset();
    vi.mocked(applyRecordConfigurationAction).mockReset();
    const { store, field } = setup(true);
    field.publishedSummary = true;
    store.edit(store.model, id("deal"), field);
    store.onChange("expression", { kind: "literal", value: { kind: "decimal", value: "10", currency: "EUR" } });
    vi.mocked(previewRecordConfigurationAction)
      .mockResolvedValueOnce(preview(field.id, "b".repeat(64), false))
      .mockResolvedValueOnce(preview(field.id, "b".repeat(64)));
    await store.onSubmit();
    expect(store.preview?.valid).toBe(true);
    expect(store.operations()).toContainEqual({
      operation: "publishSummary",
      fieldId: field.id,
      published: true,
      dependencyHash: "b".repeat(64),
    });
    store.onChange("expression", { kind: "literal", value: { kind: "decimal", value: "20", currency: "EUR" } });
    expect(store.preview).toBeNull();
    expect(store.operations().some((operation) => operation.operation === "publishSummary")).toBe(false);
  });
});

describe("field decimal display formatting", () => {
  it("round trips precision, supports zero and clearing, and retains exact defaults and unrelated formatting", () => {
    const model = createCrmPreset(company);
    const field = recordInvariant(model.fields.find((field) => field.id === id("service.amount")));
    field.format = { ...field.format, decimalPlaces: 3, color: "success" };
    field.behavior = { kind: "input", defaultValue: { kind: "decimal", value: "19.876500000125", currency: "EUR" } };
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, field.typeId, field);
    expect(store.form.decimalPlaces).toBe("3");
    expect(validate(store.operations()).operations[0]).toMatchObject({
      operation: "putField",
      field: { format: { decimalPlaces: 3, currency: "EUR", color: "success" }, behavior: field.behavior },
    });
    store.onChange("decimalPlaces", "0");
    expect(validate(store.operations()).operations[0]).toMatchObject({
      operation: "putField",
      field: { format: { decimalPlaces: 0 }, behavior: field.behavior },
    });
    store.onChange("decimalPlaces", "");
    expect(validate(store.operations()).operations[0]).toMatchObject({
      operation: "putField",
      field: { format: { decimalPlaces: null, currency: "EUR", color: "success" }, behavior: field.behavior },
    });
  });
  it.each(["0", "30"])("accepts the backend's integer formatting boundary %s", (precision) => {
    const model = createCrmPreset(company);
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("organization"), null);
    store.onChange("label", "Formatted amount");
    store.onChange("valueType", "number");
    store.onChange("decimalPlaces", precision);
    expect(validate(store.operations()).operations[0]).toMatchObject({
      operation: "putField",
      field: { format: { decimalPlaces: Number(precision), currency: null } },
    });
  });
  it.each(["-1", "31", "1.5", "invalid"])(
    "rejects invalid formatting precision %s without rounding it",
    (precision) => {
      const model = createCrmPreset(company);
      const store = new FieldModalStore(root, model, vi.fn());
      store.edit(model, id("organization"), null);
      store.onChange("label", "Formatted amount");
      store.onChange("valueType", "number");
      store.onChange("decimalPlaces", precision);
      expect(() => validate(store.operations())).toThrow();
      expect(store.form.decimalPlaces).toBe(precision);
    },
  );
  it("drops numeric display formatting when the field changes to a nonnumeric value type", () => {
    const model = createCrmPreset(company);
    const field = recordInvariant(model.fields.find((field) => field.id === id("service.amount")));
    field.format = { ...field.format, decimalPlaces: 4 };
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, field.typeId, field);
    store.onChange("valueType", "text");
    expect(store.form.decimalPlaces).toBe("");
    expect(validate(store.operations()).operations[0]).toMatchObject({
      operation: "putField",
      field: { valueType: "text", format: { decimalPlaces: null, currency: null } },
    });
  });
});

describe("configuration form validation feedback", () => {
  it.each([
    ["-1", "Common.limits.numberTooSmall"],
    ["31", "Common.limits.numberTooLarge"],
    ["1.5", "Common.limits.wholeNumber"],
    ["invalid", "Common.errors.mustNotBeBlank"],
  ])(
    "retains invalid precision %s and says so at its field without sending it or reporting an application failure",
    async (precision, words) => {
      vi.mocked(previewRecordConfigurationAction).mockClear();
      vi.mocked(applyRecordConfigurationAction).mockClear();
      vi.mocked(toastZodErrorTree).mockClear();
      const model = createCrmPreset(company);
      const store = new FieldModalStore(root, model, vi.fn());
      store.edit(model, id("organization"), null);
      store.onChange("label", "Formatted amount");
      store.onChange("valueType", "number");
      store.onChange("decimalPlaces", precision);
      await expect(store.onSubmit()).resolves.toBeUndefined();
      expect(store.form.decimalPlaces).toBe(precision);
      expect(store.isOpen).toBe(true);
      expect(store.isLoading).toBe(false);
      expect(store.preview).toBeNull();
      expect(store.getError("decimalPlaces")).toEqual([words]);
      expect(toastZodErrorTree).toHaveBeenCalledOnce();
      expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
      expect(applyRecordConfigurationAction).not.toHaveBeenCalled();
      store.onChange("decimalPlaces", "2");
      expect(store.error).toBeUndefined();
    },
  );

  const tooLong = "a".repeat(201);
  function newField(valueType = "number") {
    vi.mocked(previewRecordConfigurationAction).mockClear();
    const store = new FieldModalStore(root, createCrmPreset(company), vi.fn());
    store.edit(store.model, id("organization"), null);
    store.onChange("label", "Seats");
    store.onChange("valueType", valueType);
    return store;
  }

  it("says at the name of a field that it is too long", async () => {
    const store = newField();
    store.onChange("label", tooLong);
    await store.onSubmit();
    expect(store.getError("label")).toEqual(["Common.limits.textTooLong"]);
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it("says at the choice that it has no name", async () => {
    const store = newField("select");
    store.addOption();
    store.addOption();
    store.onChange("choices.options.0.label", "Open");
    await store.onSubmit();
    expect(store.getError("choices.options.0.label")).toBeUndefined();
    expect(store.getError("choices.options.1.label")).toEqual(["Common.errors.mustNotBeBlank"]);
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it("says at the cell of a choice that it takes a number", async () => {
    const store = newField("select");
    store.addAttributeColumn("code", "text");
    store.addAttributeColumn("rank", "number");
    store.addOption();
    store.onChange("choices.options.0.label", "Open");
    const cell = `choices.options.0.cells.${store.form.choices.columns[1].id}`;
    store.onChange(cell, "third");
    await store.onSubmit();
    expect(store.getError(cell)).toEqual(["Common.errors.recordNumberInvalid"]);
    store.onChange(cell, "3,5");
    expect(store.error).toBeUndefined();
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it.each([
    { mistake: "without a name", label: "", rank: "3" },
    { mistake: "with a wrong number", label: "Open", rank: "third" },
  ])("drops the words at a choice $mistake together with the choice", async ({ label, rank }) => {
    const store = newField("select");
    store.addAttributeColumn("rank", "number");
    store.addOption();
    store.addOption();
    store.onChange("choices.options.0.label", label);
    store.onChange(`choices.options.0.cells.${store.form.choices.columns[0].id}`, rank);
    store.onChange("choices.options.1.label", "Qualified");
    await store.onSubmit();
    expect(store.error).toBeDefined();
    store.removeOption(store.form.choices.options[0].id);
    expect(store.error).toBeUndefined();
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it("keeps the words at every field that is still wrong while another one is corrected", async () => {
    const store = newField("select");
    store.onChange("label", tooLong);
    store.addOption();
    await store.onSubmit();
    expect(store.getError("choices.options.0.label")).toEqual(["Common.errors.mustNotBeBlank"]);
    vi.mocked(toastZodErrorTree).mockClear();
    store.onChange("choices.options.0.label", "Open");
    expect(store.getError("choices.options.0.label")).toBeUndefined();
    expect(store.getError("label")).toEqual(["Common.limits.textTooLong"]);
    store.onChange("label", "Stage");
    expect(store.error).toBeUndefined();
    expect(toastZodErrorTree).not.toHaveBeenCalled();
  });

  it("drops the words at a field that takes over the value saved elsewhere", async () => {
    const model = createCrmPreset(company);
    const stage = recordInvariant(model.fields.find((field) => field.id === id("deal.stage")));
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, stage.typeId, stage);
    store.onChange("label", tooLong);
    await store.onSubmit();
    expect(store.getError("label")).toEqual(["Common.limits.textTooLong"]);
    store.rebaseDraft({
      ...model,
      revision: model.revision + 1,
      fields: model.fields.map((field) => (field.id === stage.id ? { ...field, label: "Phase" } : field)),
    });
    expect(store.getError("label")).toEqual(["Common.limits.textTooLong"]);
    store.resolveConflicts("latest");
    expect(store.form.label).toBe("Phase");
    expect(store.error).toBeUndefined();
  });

  it("says at the default value that it takes a number", async () => {
    const store = newField();
    store.onChange("hasDefaultValue", true);
    store.onChange("defaultValue", "twelve");
    await store.onSubmit();
    expect(store.getError("defaultValue")).toEqual(["Common.errors.recordNumberInvalid"]);
    store.onChange("defaultValue", "12");
    expect(store.error).toBeUndefined();
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it("says at the value of the trigger that it takes a number", async () => {
    const store = newField();
    const model = store.model;
    const amount = recordInvariant(model.fields.find((field) => field.id === id("service.amount")));
    store.edit(model, amount.typeId, null);
    store.onChange("label", "Amount when changed");
    store.chooseSource("formula");
    store.onChange("expression", { kind: "field", fieldId: amount.id });
    store.onChange("updates", "whenChanged");
    store.onChange("triggerFieldId", amount.id);
    store.onChange("triggerValue", "twelve");
    await store.onSubmit();
    expect(store.getError("triggerValue")).toEqual(["Common.errors.recordNumberInvalid"]);
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it.each([null, "deal"])("says at both names of a list that they are too long, below %s", async (parent) => {
    vi.mocked(previewRecordConfigurationAction).mockClear();
    const model = createCrmPreset(company);
    const store = new TypeModalStore(root, model, vi.fn());
    if (parent) store.editSublist(model, id(parent));
    else store.edit(model, null);
    store.onChange("name", tooLong);
    store.onChange("pluralName", tooLong);
    await store.onSubmit();
    expect(store.getError("name")).toEqual(["Common.limits.textTooLong"]);
    expect(store.getError("pluralName")).toEqual(["Common.limits.textTooLong"]);
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it("says at the name of a relationship that it is too long", async () => {
    vi.mocked(previewRecordConfigurationAction).mockClear();
    const model = createCrmPreset(company);
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"), undefined, id("service"));
    store.onChange("sourceLabel", "Offered services");
    store.onChange("targetLabel", tooLong);
    await store.onSubmit();
    expect(store.getError("sourceLabel")).toBeUndefined();
    expect(store.getError("targetLabel")).toEqual(["Common.limits.textTooLong"]);
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it("says at the name of a column through linked records that it is too long", async () => {
    vi.mocked(previewRecordConfigurationAction).mockClear();
    const model = createCrmPreset(company);
    const relation = recordInvariant(model.relationships.find((relation) => relation.sourceTypeId === id("deal")));
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"));
    store.onChange("mode", "path");
    store.onChange("path", [{ relationId: relation.id, direction: "outgoing" }]);
    store.onChange("sourceLabel", tooLong);
    await store.onSubmit();
    expect(store.getError("sourceLabel")).toEqual(["Common.limits.textTooLong"]);
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
  });

  it.each([
    ["", "Common.errors.mustNotBeBlank"],
    ["a".repeat(65), "Common.limits.textTooLong"],
  ])("says at the name of an option column what is wrong with %j", (key, words) => {
    const column = new AttributeColumnStore(newField("select"));
    column.start();
    column.onChange("key", key);
    expect(column.submit()).toBe(false);
    expect(column.getError("key")).toEqual([words]);
  });
});

describe("required configuration names", () => {
  function submitted() {
    vi.mocked(previewRecordConfigurationAction).mockClear();
    vi.mocked(applyRecordConfigurationAction).mockClear();
    vi.mocked(toastZodErrorTree).mockClear();
  }
  function sentNothing() {
    expect(toastZodErrorTree).not.toHaveBeenCalled();
    expect(previewRecordConfigurationAction).not.toHaveBeenCalled();
    expect(applyRecordConfigurationAction).not.toHaveBeenCalled();
  }

  it("marks blank relationship labels and the missing list with their messages instead of a validator toast", async () => {
    submitted();
    const model = createCrmPreset(company);
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"));
    store.onChange("sourceLabel", "   ");
    await store.onSubmit();
    expect(store.getError("targetTypeId")).toEqual(["RecordModel.relationshipEditor.listRequired"]);
    expect(store.getError("sourceLabel")).toEqual(["RecordModel.relationshipEditor.labelRequired"]);
    expect(store.getError("targetLabel")).toEqual(["RecordModel.relationshipEditor.labelRequired"]);
    expect(store.isOpen).toBe(true);
    expect(store.isLoading).toBe(false);
    sentNothing();
  });

  it("marks only the blank label once the linked list is chosen", async () => {
    submitted();
    const model = createCrmPreset(company);
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"), undefined, id("service"));
    store.onChange("sourceLabel", "Offered services");
    await store.onSubmit();
    expect(store.getError("targetTypeId")).toBeUndefined();
    expect(store.getError("sourceLabel")).toBeUndefined();
    expect(store.getError("targetLabel")).toEqual(["RecordModel.relationshipEditor.labelRequired"]);
    sentNothing();
  });

  it("clears each draft error as soon as its field is filled", async () => {
    submitted();
    const model = createCrmPreset(company);
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"), undefined, id("service"));
    await store.onSubmit();
    expect(store.getError("sourceLabel")).toEqual(["RecordModel.relationshipEditor.labelRequired"]);
    store.onChange("sourceLabel", "Offered services");
    expect(store.getError("sourceLabel")).toBeUndefined();
    expect(store.getError("targetLabel")).toEqual(["RecordModel.relationshipEditor.labelRequired"]);
    store.onChange("targetLabel", "Offered in deals");
    expect(store.error).toBeUndefined();
    sentNothing();
  });

  it("asks for the name of a column through linked records", async () => {
    submitted();
    const model = createCrmPreset(company);
    const store = new RelationshipModalStore(root, model, vi.fn());
    store.edit(model, id("deal"));
    store.onChange("mode", "path");
    await store.onSubmit();
    expect(store.getError("sourceLabel")).toEqual(["RecordModel.nameRequired"]);
    expect(store.getError("path")).toEqual(["RecordModel.relationshipEditor.pathRequired"]);
    expect(store.getError("targetLabel")).toBeUndefined();
    expect(store.getError("targetTypeId")).toBeUndefined();
    sentNothing();
  });

  it("asks for a name before previewing a new list or field", async () => {
    submitted();
    const model = createCrmPreset(company);
    const list = new TypeModalStore(root, model, vi.fn());
    list.edit(model, null);
    await list.onSubmit();
    expect(list.getError("name")).toEqual(["RecordModel.nameRequired"]);
    const field = new FieldModalStore(root, model, vi.fn());
    field.edit(model, id("organization"), null);
    await field.onSubmit();
    expect(field.getError("label")).toEqual(["RecordModel.nameRequired"]);
    sentNothing();
  });
});

describe("Channels field", () => {
  it("edits the Channels field like any field and keeps its id, type and click setting", () => {
    const model = createCrmPreset(company);
    const field = recordInvariant(model.fields.find((candidate) => candidate.id === id("capability.identity")));
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("contact"), field);
    expect(store.isChannels).toBe(true);
    expect(store.lockedType).toBe(true);
    store.onChange("label", "Identifiers");
    store.onChange("providerAvatar", false);
    store.onChange("onClick", "copy");
    const edited = validate(store.operations()).operations[0];
    expect(edited.operation === "putField" && edited.field).toMatchObject({
      id: field.id,
      label: "Identifiers",
      valueType: "channels",
      behavior: { kind: "input" },
      required: false,
      multiple: false,
      position: field.position,
      format: { onClick: "copy", providerAvatar: false },
      options: [],
    });
  });

  it("adds one Channels field from the Add menu at the end of the field order", () => {
    const model = createCrmPreset(company);
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("organization"), null, { valueType: "channels", label: "Channels" });
    expect(store.isChannels).toBe(true);
    expect(store.lockedType).toBe(false);
    const first = validate(store.operations()).operations;
    expect(validate(store.operations()).operations).toEqual(first);
    expect(first).toHaveLength(1);
    const positions = model.fields
      .filter((field) => field.typeId === id("organization"))
      .map((field) => field.position);
    expect(first[0].operation === "putField" && first[0].field).toMatchObject({
      typeId: id("organization"),
      label: "Channels",
      valueType: "channels",
      position: Math.max(...positions) + 1,
      format: { onClick: "open", providerAvatar: false },
    });
  });

  it("offers Channels as a type only while the list has none and never for an existing field", () => {
    const model = createCrmPreset(company);
    const store = new FieldModalStore(root, model, vi.fn());
    store.edit(model, id("contact"), null);
    expect(store.canChooseChannels).toBe(false);
    store.edit(model, id("organization"), null);
    expect(store.canChooseChannels).toBe(true);
    store.edit(
      model,
      id("organization"),
      recordInvariant(model.fields.find((field) => field.id === id("organization.name"))),
    );
    expect(store.canChooseChannels).toBe(false);
  });
});
