import type { RootStore } from "@/core/stores/root.store";
import type { PasskeyConfirmationOptions } from "@/features/passkey/passkey.schema";

import { startAuthentication, WebAuthnAbortService } from "@simplewebauthn/browser";
import { action, makeObservable, observable } from "mobx";

import {
  finishPasskeyConfirmationAction,
  startPasskeyConfirmationAction,
} from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/actions";
import { BaseModalStore } from "@/core/base/base-modal.store";
import { runUserAction } from "@/core/errors/report-application-error";

import { passkeyObstacle, passkeyRefusal, type PasskeyObstacle } from "./passkey-obstacle";

type PasskeyConfirmationStatus = "loading" | "ready" | "notUsed" | "noPasskey" | PasskeyObstacle;
export type PasskeyConfirmationPurpose = "takeValue" | "removeProtection" | "createFollowUp";

export class PasskeyConfirmationStore extends BaseModalStore {
  status: PasskeyConfirmationStatus = "loading";
  purpose: PasskeyConfirmationPurpose = "takeValue";
  private options: PasskeyConfirmationOptions | null = null;
  private waiting: Array<(confirmed: boolean) => void> = [];

  constructor(rootStore: RootStore) {
    super(rootStore, {});
    makeObservable(this, { status: observable, purpose: observable, setStatus: action, setPurpose: action });
  }

  setPurpose = (purpose: PasskeyConfirmationPurpose) => {
    this.purpose = purpose;
  };

  setStatus = (status: PasskeyConfirmationStatus) => {
    this.status = status;
  };

  request = (purpose: PasskeyConfirmationPurpose = "takeValue"): Promise<boolean> =>
    new Promise((resolve) => {
      this.waiting.push(resolve);
      if (this.isOpen) return;
      this.setPurpose(purpose);
      this.open();
      runUserAction(this.prepare);
    });

  confirm = async () => {
    if (!this.isOpen || this.isLoading || !this.options) return;
    const { waiting } = this;
    const isCurrent = () => this.isOpen && waiting === this.waiting;

    this.setIsLoading(true);
    try {
      const response = await startAuthentication({ optionsJSON: this.options }).catch(passkeyRefusal);
      if (!isCurrent()) return;
      if (typeof response === "string") {
        this.setStatus(response);
        return;
      }

      const result = await finishPasskeyConfirmationAction({ response }).catch(async (error: unknown) => {
        if (isCurrent()) await this.prepare();
        throw error;
      });
      if (!isCurrent()) return;
      if (!result.ok) {
        this.setError(result.error);
        await this.prepare();
        return;
      }

      this.settle(true);
      this.close();
    } finally {
      if (isCurrent()) this.setIsLoading(false);
    }
  };

  protected override prepareToClose(): boolean {
    this.settle(false);
    this.options = null;
    WebAuthnAbortService.cancelCeremony();
    return true;
  }

  private prepare = async () => {
    this.options = null;
    this.setStatus("loading");
    const obstacle = passkeyObstacle();
    if (obstacle) {
      this.setStatus(obstacle);
      return;
    }

    const { waiting } = this;
    const isCurrent = () => this.isOpen && waiting === this.waiting;
    const result = await startPasskeyConfirmationAction().catch((error: unknown) => {
      if (isCurrent()) this.close();
      throw error;
    });
    if (!isCurrent()) return;
    if (!result.ok) {
      this.setError(result.error);
      this.close();
      return;
    }

    this.options = result.data;
    this.setStatus(result.data ? "ready" : "noPasskey");
  };

  private settle(confirmed: boolean) {
    const { waiting } = this;
    this.waiting = [];
    for (const resolve of waiting) resolve(confirmed);
  }
}
