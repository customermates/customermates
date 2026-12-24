import type { AppMode } from "@/core/config/environment";
import type { RootStore } from "@/core/stores/root.store";
import type { RoutingLocale } from "@/i18n/locale-registry";

import { SignInStore } from "@/app/[locale]/(entry)/auth/signin/sign-in.store";
import { SignUpStore } from "@/app/[locale]/(entry)/auth/signup/sign-up.store";
import { LoadingOverlayStore } from "@/components/shared/loading-overlay.store";
import { LocaleStore } from "@/core/stores/locale.store";
import { NavigationGuardController } from "@/core/stores/navigation-guard.controller";

type SharedStores = Pick<RootStore, "appMode" | "loadingOverlayStore" | "localeStore" | "navigationGuard">;

export class EntryStore implements SharedStores {
  readonly navigationGuard = new NavigationGuardController();
  readonly loadingOverlayStore = new LoadingOverlayStore();
  readonly localeStore = new LocaleStore(this.asRootStore);
  readonly signInStore = new SignInStore(this.asRootStore);
  readonly signUpStore = new SignUpStore(this.asRootStore);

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
