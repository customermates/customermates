import type { z } from "zod";

import type { FindWidgetsByIdsRepo } from "./find-widgets-by-ids.repo";
import type { IdEntry } from "./check-ids";

import { CustomErrorCode } from "@/core/validation/validation.types";
import { checkIds } from "./check-ids";

export class ValidateWidgetIdsInteractor {
  constructor(private repo: FindWidgetsByIdsRepo) {}
  invoke(entries: IdEntry[], ctx: z.RefinementCtx): Promise<void> {
    return checkIds(entries, ctx, (ids) => this.repo.findIds(ids), CustomErrorCode.widgetNotFound);
  }
}
