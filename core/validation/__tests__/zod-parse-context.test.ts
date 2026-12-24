import type { $ZodRawIssue } from "zod/v4/core";

import { describe, expect, it } from "vitest";

import { createErrorHandler } from "../zod-parse-context";
import { CustomErrorCode } from "../validation.types";

describe("createErrorHandler", () => {
  it("interpolates every occurrence of a repeated placeholder", () => {
    const handler = createErrorHandler({
      [CustomErrorCode.recordValueInvalid]: "Expected {actualType}; received {actualType}.",
    });

    const message = handler({
      code: "custom",
      input: undefined,
      path: [],
      params: {
        actualType: "text",
        error: CustomErrorCode.recordValueInvalid,
      },
    } as $ZodRawIssue);

    expect(message).toBe("Expected text; received text.");
  });
});
