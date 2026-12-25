import type { AppMode } from "@/core/config/environment";
import type { RootStore } from "@/core/stores/root.store";
import type { RoutingLocale } from "@/i18n/locale-registry";

import { LocaleStore } from "@/core/stores/locale.store";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";

type SharedStores = Pick<RootStore, "appMode" | "localeStore" | "navigationGuard">;

export abstract class SignedOutStore implements SharedStores {
  readonly navigationGuard = new NavigationGuardController();
  readonly localeStore = new LocaleStore(this.asRootStore);

  constructor(
    readonly appMode: AppMode,
    locale: RoutingLocale,
  ) {
    this.localeStore.setLocale(locale);
  }

  get asRootStore(): RootStore {
    return this as SharedStores as RootStore;
  }
}
