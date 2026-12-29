import type { HasId } from "@/core/base/base-data-view.store";

import { BaseDataViewStore } from "@/core/base/base-data-view.store";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

type UpdateResult = { ok: true } | { ok: false; error: unknown };

export abstract class OperatorListStore<Row extends HasId> extends BaseDataViewStore<Row> {
  protected runUpdate(update: () => Promise<UpdateResult>): Promise<boolean> {
    return this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await update();
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return false;
      }

      await this.refresh();
      return true;
    });
  }
}
