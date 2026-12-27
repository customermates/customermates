import type { RecordModel, RecordRef } from "@/features/records/record-model.schema";
import type { ExampleRecordChange, ExampleRecordLink } from "./example-record.repo";

import { recordReferenceKey } from "@/features/records/record-reference-key";
import { isSetupWrite } from "@/features/workspace-setup/setup-references";

export type ExampleRecordFacts = {
  examples: RecordRef[];
  removable: RecordRef[];
  partOf: ReadonlyMap<string, string>;
  links: ExampleRecordLink[];
  history: ExampleRecordChange[];
  inConversations: RecordRef[];
  model: Pick<RecordModel, "types" | "fields" | "relationships">;
};

const AUTHORED_BEHAVIORS: ReadonlySet<string> = new Set(["input", "snapshot"]);

const moment = (key: string, causeId: string | null) => `${key}|${causeId}`;

export function linksPartToParent(link: ExampleRecordLink, model: Pick<RecordModel, "types">): boolean {
  return model.types.some((type) => type.id === link.source.typeId && type.parentRelationshipId === link.relationId);
}

export function removableExamples({
  examples,
  removable,
  partOf,
  links,
  history,
  inConversations,
  model,
}: ExampleRecordFacts): RecordRef[] {
  const exampleKeys = new Set(examples.map(recordReferenceKey));
  const going = new Map(removable.map((ref) => [recordReferenceKey(ref), ref]));
  const exampleOf = (key: string) => (exampleKeys.has(key) ? key : partOf.get(key));
  const keep = (key: string) => {
    const example = exampleOf(key);
    if (example) going.delete(example);
  };

  const fromSetup = new Set<string>();
  const removedOrRestored = new Set<string>();
  for (const change of history) {
    const key = recordReferenceKey(change.ref);
    if (change.kind === "record.created" && isSetupWrite(change.causeId)) fromSetup.add(key);
    if (change.kind === "record.deleted" || change.kind === "record.restored")
      removedOrRestored.add(moment(key, change.causeId));
  }
  for (const key of [...going.keys(), ...partOf.keys()]) if (!fromSetup.has(key)) keep(key);
  for (const ref of inConversations) keep(recordReferenceKey(ref));

  const belongsToExample = (key: string) => exampleKeys.has(key) || (partOf.has(key) && fromSetup.has(key));
  for (const { source, target } of links) {
    const [from, to] = [recordReferenceKey(source), recordReferenceKey(target)];
    if (!belongsToExample(to)) keep(from);
    if (!belongsToExample(from)) keep(to);
  }

  const authored = (fieldId: string) => {
    const field = model.fields.find((candidate) => candidate.id === fieldId);
    return !field || AUTHORED_BEHAVIORS.has(field.behavior.kind);
  };
  const relinked = (key: string, change: ExampleRecordChange) =>
    change.links.some((link) => {
      if (linksPartToParent(link, model)) return true;
      const source = recordReferenceKey(link.source);
      const other = source === key ? recordReferenceKey(link.target) : source;
      return exampleOf(other) !== undefined && !removedOrRestored.has(moment(other, change.causeId));
    });
  for (const change of history) {
    if (change.kind !== "record.updated" || change.automatic || isSetupWrite(change.causeId)) continue;
    const key = recordReferenceKey(change.ref);
    if (
      change.assignmentsChanged ||
      change.identitiesChanged ||
      change.changedFieldIds.some(authored) ||
      relinked(key, change)
    )
      keep(key);
  }

  const relationships = new Map(model.relationships.map((relation) => [relation.id, relation]));
  const isGoing = (key: string) => going.has(exampleOf(key) ?? "");
  let settled = false;
  while (!settled) {
    settled = true;
    for (const link of links) {
      const [from, to] = [recordReferenceKey(link.source), recordReferenceKey(link.target)];
      if (isGoing(from) === isGoing(to)) continue;
      const relation = relationships.get(link.relationId);
      const behavior = isGoing(from) ? relation?.onSourceDelete : relation?.onTargetDelete;
      if (behavior === "unlink") continue;
      keep(from);
      keep(to);
      settled = false;
    }
  }
  return [...going.values()];
}
