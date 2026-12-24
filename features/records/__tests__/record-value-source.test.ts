import { describe, expect, it } from "vitest";

import type { RecordField, RecordModelView } from "../record-model.schema";

import { createCrmPreset, presetId } from "../crm-preset";
import { calculationSentence, sentenceText } from "../calculation-sentence";
import { recordValueSource } from "../record-value-source";
import type { SentenceModel } from "../formula-references";

import { formulaReferences, withFormulaReferences } from "../formula-references";

const company = "6487f9fb-7b10-439a-b783-9d3da8184b14";
const model = { ...createCrmPreset(company), capabilities: [] } as unknown as RecordModelView;
const id = (key: string) => presetId(company, key);
const fieldOf = (key: string) => model.fields.find((field) => field.id === id(key)) as RecordField;
const t = (key: string, values: Record<string, string> = {}) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, value),
    {
      "RecordModel.calculationFlow.sentence.formula": "{field} is calculated as {formula}.",
      "RecordModel.calculationFlow.sentence.lookup": "{field} shows the {value} of the linked {list}.",
      "RecordModel.calculationFlow.sentence.sum": "{field} adds up the {value} of all linked {list}.",
      "RecordModel.calculationFlow.sentence.count": "{field} counts the linked {list}.",
      "RecordModel.calculationFlow.sentence.throughList": "{list} of the {via}",
      "RecordModel.calculationFlow.text.linkedValue": "{list} {value}",
      "RecordModel.valueSource.from": "From {list} · {value}",
      "RecordModel.valueSource.savedOnCreate": "Saved when the {list} is created",
      "RecordModel.valueSource.savedOnRequest": "Saved on request",
      "RecordModel.valueSource.savedWhenChanged": "Saved when {field} changes",
      "RecordModel.valueSource.savedWhenChangedTo": "Saved when {field} changes to {value}",
      "RecordModel.valueSource.savedWhenLinked": "Saved when a linked record is chosen",
    }[key] ?? key,
  );
const format = {
  decimal: (value: string) => value,
  isoDate: (value: string) => value,
};
type SourceField = Parameters<typeof recordValueSource>[0]["field"];
const source = (field: SourceField) => recordValueSource({ model, field, t, format });
const calculated = model.fields.filter((field) => field.behavior.kind !== "input");
const ofShape = (match: (described: NonNullable<ReturnType<typeof calculationSentence>>) => boolean) =>
  calculated.find((field) => {
    const described = calculationSentence({ model, field, t, format });
    return described !== null && described.saved === null && match(described);
  });

describe("record value source line", () => {
  it("names input fields nothing and every starter calculation without placeholders", () => {
    expect(source(fieldOf("deal.name"))).toBeNull();
    for (const field of calculated) {
      const text = sentenceText(source(field)?.segments ?? []);
      expect(text, field.label).not.toMatch(/^Calculated · /);
      expect(source(field)?.kind, field.label).toMatch(/^(calculation|lookup|saved)$/);
      expect(text, field.label).not.toMatch(/\{|\}|\u0000|undefined/);
    }
  });

  it("shows a formula as the formula only and a rollup as its sentence, without a Calculated prefix", () => {
    const formula = ofShape((described) => described.reducer === null);
    const formulaText = sentenceText(source(formula as RecordField)?.segments ?? []);
    expect(source(formula as RecordField)?.kind).toBe("calculation");
    expect(formulaText.startsWith("Calculated")).toBe(false);
    expect(formulaText).not.toContain("is calculated as");
    expect(sentenceText(source(fieldOf("deal.totalValue"))?.segments ?? [])).toBe(
      "Value adds up the Amount of all linked Line items.",
    );
  });

  it("shows a lookup as From with its list chip and the single hop to open the linked record", () => {
    const snapshot = fieldOf("lineItem.savedPrice");
    if (snapshot.behavior.kind !== "snapshot") throw new Error("The saved price is a snapshot");
    const lookup = {
      ...snapshot,
      behavior: { kind: "lookup", expression: snapshot.behavior.expression },
    } as RecordField;
    const result = source(lookup);
    expect(sentenceText(result?.segments ?? [])).toMatch(/^From .+ · .+$/);
    expect(result?.segments.some((segment) => typeof segment !== "string" && segment.kind === "list")).toBe(true);
    expect(result?.kind).toBe("lookup");
    expect(result?.lookup).toMatchObject({ relationId: expect.any(String), direction: expect.any(String) });
  });

  it("shows when a snapshot is saved, with its trigger field as a reference", () => {
    const result = source(fieldOf("lineItem.savedPrice"));
    expect(result?.kind).toBe("saved");
    expect(sentenceText(result?.segments ?? [])).toBe("Saved when Pricing changes to Saved price");
    expect(result?.segments).toContainEqual({
      kind: "field",
      id: id("lineItem.pricingMode"),
      label: "Pricing",
      typeId: id("lineItem"),
    });
  });

  it("shows that a snapshot is saved with the record it reads", () => {
    const field = fieldOf("lineItem.savedPrice");
    if (field.behavior.kind !== "snapshot") throw new Error("The saved price is a snapshot");
    const linked = { ...field, behavior: { ...field.behavior, capture: "whenLinked" as const } };
    expect(source(linked)).toEqual({
      kind: "saved",
      segments: ["Saved when a linked record is chosen"],
      lookup: null,
    });
  });

  it("names a lookup's linked list and field from the formula references of a one-list payload", () => {
    const savedPrice = fieldOf("lineItem.savedPrice");
    if (savedPrice.behavior.kind !== "snapshot") throw new Error("The saved price is a snapshot");
    const lookup = {
      ...savedPrice,
      behavior: { kind: "lookup", expression: savedPrice.behavior.expression },
    } as RecordField;
    const present = {
      fields: model.fields.filter((field) => field.typeId === id("lineItem")),
      types: model.types.filter((type) => type.id === id("lineItem")),
      relationships: model.relationships.filter((relation) => relation.id === id("lineItem.deal")),
    };
    const describe = (sentenceModel: SentenceModel) =>
      recordValueSource({ model: sentenceModel, field: lookup, t, format });

    expect(describe(present)).toBeNull();

    const references = formulaReferences([lookup], createCrmPreset(company), present, () => true);
    const result = describe(withFormulaReferences(present, references));
    expect(sentenceText(result?.segments ?? [])).toBe("From Service · Price");
    expect(result?.segments).toContainEqual({ kind: "list", id: id("service"), label: "Service", icon: "package" });
    expect(result?.segments).toContainEqual({
      kind: "field",
      id: id("service.amount"),
      label: "Price",
      typeId: id("service"),
    });
    expect(
      formulaReferences([lookup], createCrmPreset(company), present, (typeId) => typeId !== id("service")),
    ).toEqual({
      fields: [],
      types: [],
      relationships: [],
    });
  });

  it("gives readers without the formula no calculation line", () => {
    const field = fieldOf("deal.totalValue");
    const hidden = { ...field, behavior: { ...field.behavior, expression: undefined } } as unknown as RecordField;
    expect(source(hidden)).toBeNull();
  });
});
