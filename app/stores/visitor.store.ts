import type { RootStore } from "@/core/stores/root.store";

import { SignedOutStore } from "./signed-out.store";

import { IntlStore } from "@/core/stores/intl.store";

export class VisitorStore extends SignedOutStore implements Pick<RootStore, "intlStore"> {
  readonly userStore = { user: null };
  readonly intlStore = new IntlStore(this.asRootStore);
}
