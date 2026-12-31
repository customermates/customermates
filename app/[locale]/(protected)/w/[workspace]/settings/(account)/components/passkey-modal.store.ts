import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { PasskeyDto } from "@/features/passkey/passkey.schema";

import { startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import { action, makeObservable, observable } from "mobx";

import { passkeyRefusal } from "@/app/components/passkeys/passkey-obstacle";
import { BaseModalStore } from "@/core/base/base-modal.store";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";
import { CustomErrorCode } from "@/core/validation/validation.types";

import { finishPasskeyRegistrationAction, startPasskeyRegistrationAction } from "../actions";

export class PasskeyModalStore extends BaseModalStore<{ name: string }> {
  refusal: ReturnType<typeof passkeyRefusal> | null = null;
  private sessionGeneration = 0;

  constructor(
    rootStore: RootStore,
    private readonly onAdded: (passkey: PasskeyDto) => void,
    private readonly onSignInExpired: () => void,
  ) {
    super(rootStore, { name: "" }, undefined, { register: false });
    makeObservable(this, { refusal: observable, setRefusal: action });
  }

  setRefusal = (refusal: ReturnType<typeof passkeyRefusal> | null) => {
    this.refusal = refusal;
  };

  add = () => {
    this.setRefusal(null);
    this.openWith({ name: "" });
  };

  protected override prepareToClose(): boolean {
    this.sessionGeneration += 1;
    WebAuthnAbortService.cancelCeremony();
    return true;
  }

  onSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (!this.isOpen || this.isLoading) return;

    this.setRefusal(null);
    this.setError(undefined);
    this.setIsLoading(true);
    const session = this.sessionGeneration;
    const isCurrent = () => session === this.sessionGeneration && this.isOpen;
    try {
      const { name } = this.form;
      const started = await startPasskeyRegistrationAction({ name });
      if (!isCurrent()) return;
      if (!started.ok) {
        this.refuse(started);
        return;
      }

      const response = await startRegistration({ optionsJSON: started.data }).catch(passkeyRefusal);
      if (!isCurrent()) return;
      if (typeof response === "string") {
        this.setRefusal(response);
        return;
      }

      const finished = await finishPasskeyRegistrationAction({ name, response });
      if (!finished.ok) {
        if (isCurrent()) this.refuse(finished);
        else toastZodErrorTree(finished.error);
        return;
      }

      this.onAdded(finished.data);
      this.toastSuccess("Passkeys.added");
      if (isCurrent()) this.close();
    } finally {
      if (isCurrent()) this.setIsLoading(false);
    }
  };

  private refuse({ code, error }: { code?: string; error: Parameters<typeof this.setError>[0] }) {
    if (code === CustomErrorCode.passkeyFreshSignInRequired) this.onSignInExpired();
    this.setError(error);
  }
}
