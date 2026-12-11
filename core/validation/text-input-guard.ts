import { z } from "zod";

import { CustomErrorCode } from "./validation.types";

type TextPath = Array<string | number>;

export type MalformedText = { path: TextPath; code: CustomErrorCode };

const MAX_DEPTH = 64;

export function malformedTextCode(value: string): CustomErrorCode | null {
  if (value.includes("\u0000")) return CustomErrorCode.mustNotContainNullChars;
  if (!value.isWellFormed()) return CustomErrorCode.mustNotContainInvalidChars;
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function findMalformedText(input: unknown): MalformedText[] {
  const found: MalformedText[] = [];
  const seen = new WeakSet<object>();

  const visit = (value: unknown, path: TextPath, depth: number) => {
    if (typeof value === "string") {
      const code = malformedTextCode(value);
      if (code) found.push({ path, code });
      return;
    }
    if (depth >= MAX_DEPTH || typeof value !== "object" || value === null || seen.has(value)) return;
    if (Array.isArray(value)) {
      seen.add(value);
      value.forEach((item, index) => visit(item, [...path, index], depth + 1));
      return;
    }
    if (!isPlainObject(value)) return;
    seen.add(value);
    for (const [key, item] of Object.entries(value)) {
      const keyCode = malformedTextCode(key);
      if (keyCode) found.push({ path: [...path, key], code: keyCode });
      visit(item, [...path, key], depth + 1);
    }
  };

  visit(input, [], 0);
  return found;
}

export const WellFormedTextInputSchema = z.unknown().superRefine((value, ctx) => {
  for (const { path, code } of findMalformedText(value))
    ctx.addIssue({ code: "custom", path, params: { error: code } });
});
