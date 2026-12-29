import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { PasskeyDto } from "@/features/passkey/passkey.schema";

import { startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import { action, makeObservable, observable } from "mobx";

import { BaseModalStore } from "@/core/base/base-modal.store";

import { finishPasskeyRegistrationAction, startPasskeyRegistrationAction } from "../actions";

export class PasskeyModalStore extends BaseModalStore<{ name: string }> {
  notUsed = false;

  constructor(
    rootStore: RootStore,
    private readonly onAdded: (passkey: PasskeyDto) => void,
  ) {
    super(rootStore, { name: "" }, undefined, { register: false });
    makeObservable(this, { notUsed: observable, setNotUsed: action });
  }

  setNotUsed = (notUsed: boolean) => {
    this.notUsed = notUsed;
  };

  add = () => {
    this.setNotUsed(false);
    this.openWith({ name: "" });
  };

  protected override prepareToClose(): boolean {
    WebAuthnAbortService.cancelCeremony();
    return true;
  }

  onSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (!this.isOpen || this.isLoading) return;

    this.setNotUsed(false);
    this.setError(undefined);
    this.setIsLoading(true);
    try {
      const started = await startPasskeyRegistrationAction();
      if (!started.ok) {
        this.setError(started.error);
        return;
      }

      const response = await startRegistration({ optionsJSON: started.data }).catch(() => null);
      if (!this.isOpen) return;
      if (!response) {
        this.setNotUsed(true);
        return;
      }

      const finished = await finishPasskeyRegistrationAction({ name: this.form.name, response });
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
