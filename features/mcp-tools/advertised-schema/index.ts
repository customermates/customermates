import type { JsonSchema } from "../tool-definitions";

import { withoutRedundantKeywords } from "./redundant-keywords";
import { withSharedDefinitions } from "./shared-definitions";
import { shallowOutputSchema } from "./shallow-output";

export function advertisedInputSchema(schema: JsonSchema): JsonSchema {
  return withSharedDefinitions(withoutRedundantKeywords(schema));
}

export function advertisedOutputSchema(schema: JsonSchema): JsonSchema {
  return shallowOutputSchema(withoutRedundantKeywords(schema));
}
