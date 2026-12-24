import { z } from "zod";

import { CustomErrorCode } from "./validation.types";

const NUL_CHARACTER = String.fromCharCode(0);
const SINGLE_LINE = /^[^\p{Cc}\u2028\u2029]*$/u;

export function refuseNulCharacter(value: string, ctx: z.RefinementCtx): void {
  if (value.includes(NUL_CHARACTER))
    ctx.addIssue({ code: "custom", params: { error: CustomErrorCode.mustNotContainNullChars } });
}

export function nonBlankText(max: number) {
  return z
    .string()
    .max(max)
    .superRefine((value, ctx) => {
      if (value.trim().length === 0)
        ctx.addIssue({ code: "custom", params: { error: CustomErrorCode.mustNotBeBlank } });
      refuseNulCharacter(value, ctx);
    });
}

export function singleLine(max: number) {
  return z
    .string()
    .overwrite((value) => value.replaceAll("\t", " "))
    .trim()
    .max(max)
    .regex(SINGLE_LINE);
}

export function singleLineText(max: number) {
  return singleLine(max).min(1);
}

export function acceptedCheckbox(error: CustomErrorCode) {
  return z.boolean().refine((accepted) => accepted, { params: { error } });
}
