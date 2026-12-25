import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { ExampleRecordChange, ExampleRecordLink } from "../example-record.repo";

import { describe, expect, it } from "vitest";

import { recordReferenceKey } from "@/features/records/record-reference-key";
import { removableExamples, type ExampleRecordFacts } from "../removable-examples";

const SETUP_CAUSE = "workspace-setup:setup-1:sample:deal:0";
const deal: RecordRef = { typeId: "deals", recordId: "deal" };
const company: RecordRef = { typeId: "companies", recordId: "company" };
const line: RecordRef = { typeId: "lines", recordId: "line" };
const own: RecordRef = { typeId: "companies", recordId: "own" };
const dealCompany: ExampleRecordLink = { relationId: "dealCompany", source: deal, target: company };
const lineDeal: ExampleRecordLink = { relationId: "lineDeal", source: line, target: deal };

type Deletion = "unlink" | "cascade" | "restrict";

function model(onTargetDelete: Deletion = "unlink") {
  return {
    types: [
      { id: "deals", parentRelationshipId: null },
      { id: "companies", parentRelationshipId: null },
      { id: "lines", parentRelationshipId: "lineDeal" },
    ],
    fields: [
      { id: "name", behavior: { kind: "input" } },
      { id: "savedPrice", behavior: { kind: "snapshot" } },
      { id: "total", behavior: { kind: "rollup" } },
    ],
    relationships: [
      { id: "dealCompany", onSourceDelete: "unlink", onTargetDelete },
      { id: "lineDeal", onSourceDelete: "unlink", onTargetDelete: "cascade" },
    ],
  } as unknown as RecordModel;
}

function change(ref: RecordRef, overrides: Partial<ExampleRecordChange> = {}): ExampleRecordChange {
  return {
    ref,
    kind: "record.updated",
    causeId: "somebody",
    automatic: false,
    changedFieldIds: [],
    assignmentsChanged: false,
    identitiesChanged: false,
    links: [],
    ...overrides,
  };
}

const created = (ref: RecordRef, causeId: string | null = SETUP_CAUSE) =>
  change(ref, { kind: "record.created", causeId, changedFieldIds: ["name"] });

function remaining({ history = [], ...overrides }: Partial<ExampleRecordFacts> = {}) {
  return removableExamples({
    examples: [deal, company],
    removable: [deal, company],
    partOf: new Map([[recordReferenceKey(line), recordReferenceKey(deal)]]),
    links: [dealCompany, lineDeal],
    history: [created(deal), created(company), created(line), ...history],
    inConversations: [],
    model: model(),
    ...overrides,
  }).map((ref) => ref.recordId);
}

describe("removableExamples", () => {
  it("offers untouched examples, whatever the setup itself wrote later", () => {
    expect(remaining()).toEqual(["deal", "company"]);
    expect(
      remaining({
        history: [
          change(company, { causeId: SETUP_CAUSE, links: [{ ...dealCompany }] }),
          change(deal, { causeId: SETUP_CAUSE, changedFieldIds: ["name"], links: [{ ...lineDeal }] }),
        ],
      }),
    ).toEqual(["deal", "company"]);
  });

  it.each([
    ["an entered value", { changedFieldIds: ["name"] }],
    ["a saved value", { changedFieldIds: ["savedPrice"] }],
    ["a value of a field that is gone", { changedFieldIds: ["removed"] }],
    ["the assigned members", { assignmentsChanged: true }],
    ["the contact details", { identitiesChanged: true }],
  ])("keeps an example when somebody changed %s", (_label, overrides) => {
    expect(remaining({ history: [change(deal, overrides)] })).toEqual(["company"]);
  });

  it("ignores recalculated values and automatic writes", () => {
    expect(remaining({ history: [change(deal, { changedFieldIds: ["total"] })] })).toEqual(["deal", "company"]);
    expect(remaining({ history: [change(deal, { automatic: true, changedFieldIds: ["name"] })] })).toEqual([
      "deal",
      "company",
    ]);
  });

  it("takes a change of a line for a change of the record it belongs to", () => {
    expect(remaining({ history: [change(line, { changedFieldIds: ["name"] })] })).toEqual(["company"]);
    const deletedLine = { ...lineDeal, source: { ...line, recordId: "deleted-line" } };
    expect(remaining({ history: [change(deal, { links: [deletedLine] })] })).toEqual(["company"]);
  });

  it("keeps an example without a trace of the setup", () => {
    expect(remaining({ history: [], examples: [deal, company], removable: [deal, company, own] })).toEqual([
      "deal",
      "company",
    ]);
  });

  it("keeps an example with a live link to an own record or a line somebody added", () => {
    expect(remaining({ links: [dealCompany, lineDeal, { ...dealCompany, target: own }] })).toEqual(["company"]);
    const added = { typeId: "lines", recordId: "added" };
    expect(
      remaining({
        partOf: new Map([line, added].map((ref) => [recordReferenceKey(ref), recordReferenceKey(deal)])),
        links: [dealCompany, lineDeal, { ...lineDeal, source: added }],
        history: [created(added, "somebody")],
      }),
    ).toEqual(["company"]);
  });

  it("keeps an example that is part of a conversation", () => {
    expect(remaining({ inConversations: [company] })).toEqual(["deal"]);
  });

  it("counts a link between two examples as a change of both, unless one was deleted or restored with it", () => {
    const relinked = [deal, company].map((ref) => change(ref, { links: [dealCompany] }));
    expect(remaining({ history: relinked })).toEqual([]);
    expect(
      remaining({
        history: [
          change(company, { kind: "record.deleted", links: [dealCompany] }),
          change(deal, { links: [dealCompany] }),
        ],
      }),
    ).toEqual(["deal", "company"]);
  });

  it.each<[Deletion, string[]]>([
    ["unlink", ["company"]],
    ["cascade", []],
    ["restrict", []],
  ])("with a relationship set to %s on deletion, a kept deal leaves %j to remove", (onTargetDelete, expected) => {
    const history = [change(deal, { changedFieldIds: ["name"] })];
    expect(remaining({ history, model: model(onTargetDelete) })).toEqual(expected);
  });

  it("leaves out what the member may not delete, and what would go along with it", () => {
    expect(remaining({ removable: [company] })).toEqual(["company"]);
    expect(remaining({ removable: [company], model: model("cascade") })).toEqual([]);
  });
});
