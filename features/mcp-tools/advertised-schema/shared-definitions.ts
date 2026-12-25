import { createHash } from "node:crypto";

import { isJsonObject } from "@/core/utils/json-object";

import type { JsonSchema } from "../tool-definitions";

import { DEFINITIONS, SCHEMA_LISTS, SCHEMA_MAPS, SCHEMA_VALUES } from "./schema-keywords";

const SHARED_DEFINITION_MIN_CHARS = 200;
const REFERENCE_CHARS = 40;

type JsonNode = Record<string, unknown> | unknown[];
type Slot = { parent: JsonNode; key: string | number; path: string[]; definition: boolean };
type Fingerprint = { hash: string; size: number };

function schemaSlots(node: Record<string, unknown>, path: string[], slots: Slot[]) {
  for (const [key, value] of Object.entries(node)) {
    if (SCHEMA_MAPS.has(key) && isJsonObject(value)) {
      for (const [name, child] of Object.entries(value)) {
        if (!isJsonObject(child)) continue;
        slots.push({ parent: value, key: name, path: [...path, name], definition: key === DEFINITIONS });
        schemaSlots(child, [...path, name], slots);
      }
    } else if (SCHEMA_LISTS.has(key) && Array.isArray(value)) {
      value.forEach((child, index) => {
        if (!isJsonObject(child)) return;
        slots.push({ parent: value, key: index, path, definition: false });
        schemaSlots(child, path, slots);
      });
    } else if (SCHEMA_VALUES.has(key) && isJsonObject(value)) {
      const childPath = key === "items" ? [...path, "item"] : path;
      slots.push({ parent: node, key, path: childPath, definition: false });
      schemaSlots(value, childPath, slots);
    }
  }
}

function fingerprint(node: unknown, memo: WeakMap<object, Fingerprint>): Fingerprint {
  if (node === null || typeof node !== "object") {
    const text = JSON.stringify(node) ?? "null";
    return { hash: text.length <= 40 ? text : createHash("sha1").update(text).digest("base64"), size: text.length };
  }
  const known = memo.get(node);
  if (known) return known;
  const parts = Array.isArray(node)
    ? node.map((child) => fingerprint(child, memo))
    : Object.entries(node).map(([key, child]) => {
        const inner = fingerprint(child, memo);
        return { hash: `${JSON.stringify(key)}:${inner.hash}`, size: key.length + 3 + inner.size };
      });
  const open = Array.isArray(node) ? "[" : "{";
  const result = {
    hash: createHash("sha1")
      .update(`${open}${parts.map((part) => part.hash).join(",")}`)
      .digest("base64"),
    size: 2 + Math.max(0, parts.length - 1) + parts.reduce((sum, part) => sum + part.size, 0),
  };
  memo.set(node, result);
  return result;
}

function definitionName(path: string[], taken: Record<string, unknown>): string {
  const meaningful = path.filter((step) => step !== DEFINITIONS);
  const last = meaningful.at(-1);
  const base =
    last === "item" && meaningful.length > 1
      ? `${meaningful.at(-2)}Item`
      : (last ?? "shared").replace(/[^A-Za-z0-9_]/g, "_") || "shared";
  let name = base;
  for (let suffix = 2; name in taken; suffix += 1) name = `${base}${suffix}`;
  return name;
}

function slotValue(slot: Slot): unknown {
  return (slot.parent as Record<string | number, unknown>)[slot.key];
}

function largestRepeat(root: Record<string, unknown>): Slot[] | undefined {
  const slots: Slot[] = [];
  schemaSlots(root, [], slots);
  const memo = new WeakMap<object, Fingerprint>();
  const groups = new Map<string, { size: number; slots: Slot[] }>();
  for (const slot of slots) {
    if (slot.definition) continue;
    const { hash, size } = fingerprint(slotValue(slot), memo);
    if (size < SHARED_DEFINITION_MIN_CHARS) continue;
    const group = groups.get(hash) ?? { size, slots: [] };
    group.slots.push(slot);
    groups.set(hash, group);
  }
  let best: { saving: number; slots: Slot[] } | undefined;
  for (const group of groups.values()) {
    if (group.slots.length < 2) continue;
    const saving = group.size * (group.slots.length - 1) - REFERENCE_CHARS * group.slots.length;
    if (saving > 0 && (!best || saving > best.saving)) best = { saving, slots: group.slots };
  }
  if (!best) return undefined;
  const text = JSON.stringify(slotValue(best.slots[0]));
  const same = best.slots.filter((slot) => JSON.stringify(slotValue(slot)) === text);
  return same.length > 1 ? same : undefined;
}

export function withSharedDefinitions(schema: JsonSchema): JsonSchema {
  const root = structuredClone(schema) as Record<string, unknown>;
  for (let repeat = largestRepeat(root); repeat; repeat = largestRepeat(root)) {
    const definitions = isJsonObject(root[DEFINITIONS]) ? root[DEFINITIONS] : {};
    const name = definitionName(repeat[0].path, definitions);
    root[DEFINITIONS] = { ...definitions, [name]: structuredClone(slotValue(repeat[0])) };
    for (const slot of repeat)
      (slot.parent as Record<string | number, unknown>)[slot.key] = { $ref: `#/${DEFINITIONS}/${name}` };
  }
  return root;
}
