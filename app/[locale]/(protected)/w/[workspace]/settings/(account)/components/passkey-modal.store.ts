import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { PasskeyDto } from "@/features/passkey/passkey.schema";

import { startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import { action, makeObservable, observable } from "mobx";

import { passkeyRefusal } from "@/app/components/passkeys/passkey-obstacle";
import { BaseModalStore } from "@/core/base/base-modal.store";

import { finishPasskeyRegistrationAction, startPasskeyRegistrationAction } from "../actions";

export class PasskeyModalStore extends BaseModalStore<{ name: string }> {
  refusal: ReturnType<typeof passkeyRefusal> | null = null;

  constructor(
    rootStore: RootStore,
    private readonly onAdded: (passkey: PasskeyDto) => void,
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
    WebAuthnAbortService.cancelCeremony();
    return true;
  }

  onSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (!this.isOpen || this.isLoading) return;

    this.setRefusal(null);
    this.setError(undefined);
    this.setIsLoading(true);
    try {
      const { name } = this.form;
      const started = await startPasskeyRegistrationAction({ name });
      if (!started.ok) {
        this.setError(started.error);
        return;
      }

      const response = await startRegistration({ optionsJSON: started.data }).catch(passkeyRefusal);
      if (!this.isOpen) return;
      if (typeof response === "string") {
        this.setRefusal(response);
        return;
      }

      const finished = await finishPasskeyRegistrationAction({ name, response });
      if (!finished.ok) {
        this.setError(finished.error);
        return;
      }

      this.onAdded(finished.data);
      this.toastSuccess("Passkeys.added");
      this.close();
    } finally {
      this.setIsLoading(false);
    }
  };
}
