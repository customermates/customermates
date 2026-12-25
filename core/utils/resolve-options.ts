import "server-only";

import type { InteractorOutcome, InteractorResult } from "@/core/validation/validation.utils";

import { z } from "zod";

import { serializeTypedData } from "./action-result";

const OptionIdsSchema = z.array(z.uuid()).max(100);

export async function resolveOptions<Entity, Option>(
  ids: string[],
  read: (id: string) => InteractorResult<Entity>,
  toOption: (entity: Entity) => Option,
) {
  const selected = OptionIdsSchema.parse([...new Set(ids)]);
  const results = Promise.all(selected.map((id) => read(id)));
  return serializeTypedData(
    results.then((data): InteractorOutcome<typeof data> => ({ ok: true, data })),
    (settled) => settled.flatMap((result) => (result.ok ? [toOption(result.data)] : [])),
  );
}
