import type { z } from "zod";

import { issueText, type Translate } from "./issue-text";

export function parseInWords<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  t: Translate,
): z.ZodSafeParseResult<z.output<Schema>> {
  return schema.safeParse(input, {
    error: (issue) => issueText(issue, t) ?? t("Common.errors.recordValueTypeMismatch"),
  });
}
