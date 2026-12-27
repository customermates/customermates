import type { RootStore } from "@/core/stores/root.store";

import { SignedOutStore } from "./signed-out.store";

import { SignInStore } from "@/app/[locale]/(entry)/auth/signin/sign-in.store";
import { SignUpStore } from "@/app/[locale]/(entry)/auth/signup/sign-up.store";
import { LoadingOverlayStore } from "@/components/shared/loading-overlay.store";

export class EntryStore extends SignedOutStore implements Pick<RootStore, "loadingOverlayStore"> {
  readonly loadingOverlayStore = new LoadingOverlayStore();
  readonly signInStore = new SignInStore(this.asRootStore);
  readonly signUpStore = new SignUpStore(this.asRootStore);
}
