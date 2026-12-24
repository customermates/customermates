import { z } from "zod";

import { CustomErrorCode } from "./validation.types";

const NUL_CHARACTER = String.fromCharCode(0);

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
